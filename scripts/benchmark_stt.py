"""Explicit, bounded local ASR release smoke. No credential, microphone, or candidate data."""
import argparse
import importlib.metadata
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path


MODEL = "Systran/faster-whisper-tiny.en"
REVISION = "0d3d19a32d3338f10357c0889762bd8d64bbdeba"
FILES = ("model.bin","config.json","tokenizer.json","vocabulary.txt")
REFERENCE = "The quick brown fox jumps over the lazy dog."
MAX_WER = 0.65


def word_error(reference, hypothesis):
    ref = re.findall(r"[a-z0-9]+",reference.lower())
    hyp = re.findall(r"[a-z0-9]+",hypothesis.lower())
    if not ref:
        raise ValueError("The reference must contain at least one word.")
    previous = list(range(len(hyp)+1))
    for i,word in enumerate(ref,1):
        current = [i]
        for j,other in enumerate(hyp,1):
            current.append(min(previous[j]+1,current[j-1]+1,previous[j-1]+int(word!=other)))
        previous = current
    return previous[-1],len(ref),previous[-1]/len(ref)


def run_worker(directory):
    from huggingface_hub import snapshot_download
    from backend.local_stt import transcribe
    started = time.perf_counter()
    synth = shutil.which("espeak-ng") or shutil.which("espeak")
    ffmpeg = shutil.which("ffmpeg")
    if not synth or not ffmpeg:
        raise RuntimeError("Install espeak-ng (or espeak) and FFmpeg.")
    raw = directory / "synthetic.wav"
    pcm = directory / "pcm.wav"
    subprocess.run([synth,"-v","en-us","-s","140","-w",str(raw),REFERENCE],
                   check=True,timeout=15,stdout=subprocess.DEVNULL)
    subprocess.run([ffmpeg,"-nostdin","-loglevel","error","-y","-i",str(raw),
                    "-t","15","-ac","1","-ar","16000","-c:a","pcm_s16le",str(pcm)],
                   check=True,timeout=20)
    with wave.open(str(pcm),"rb") as wav:
        seconds=wav.getnframes()/wav.getframerate()
    download_start=time.perf_counter()
    model_dir = Path(snapshot_download(MODEL,revision=REVISION,allow_patterns=list(FILES),
                                       token=False,max_workers=2))
    download_seconds = time.perf_counter()-download_start
    os.environ["LOCAL_WHISPER_MODEL_PATH"]=str(model_dir)
    audio=pcm.read_bytes()
    inference_start=time.perf_counter()
    result=transcribe(audio)
    elapsed=time.perf_counter()-inference_start
    transcript=result["text"]
    edits,words,wer=word_error(REFERENCE,transcript)
    return {"passed":result["source"]=="faster-whisper" and bool(transcript.strip()) and wer<=MAX_WER,
            "adapter":result["source"],"model":MODEL,"revision":REVISION,"device":"cpu","compute_type":"int8",
            "reference":REFERENCE,"transcript":transcript,"word_edits":edits,"reference_words":words,
            "word_error_rate":round(wer,4),"maximum_smoke_wer":MAX_WER,
            "audio_seconds":round(seconds,3),"audio_bytes":len(audio),
            "audio_format":"16 kHz mono 16-bit PCM WAV",
            "model_bytes":sum((model_dir/name).stat().st_size for name in FILES),
            "model_fetch_seconds":round(download_seconds,3),"cold_adapter_seconds":round(elapsed,3),
            "real_time_factor":round(elapsed/seconds,3),"total_seconds":round(time.perf_counter()-started,3),
            "python":platform.python_version(),"packages":{p:importlib.metadata.version(p) for p in
            ("faster-whisper","ctranslate2","onnxruntime","av","huggingface-hub")}}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,default=Path("stt-smoke.json"))
    parser.add_argument("--worker",type=Path,help=argparse.SUPPRESS)
    args=parser.parse_args()
    if args.worker:
        try:
            data=run_worker(args.worker)
        except Exception as exc:
            # External libraries can include transient signed URLs in their exception messages.
            data={"passed":False,"model":MODEL,"revision":REVISION,"error":type(exc).__name__}
            if isinstance(exc,(ModuleNotFoundError,FileNotFoundError)):
                data["hint"]="Install the optional CPU dependencies and synthesis tools."
        (args.worker/"result.json").write_text(json.dumps(data),encoding="utf8")
        return 0 if data["passed"] else 1
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp)
        env={**os.environ,"HF_HUB_DISABLE_IMPLICIT_TOKEN":"1","HF_HUB_DISABLE_TELEMETRY":"1",
             "HF_HUB_DISABLE_XET":"1","HF_HUB_ETAG_TIMEOUT":"15","HF_HUB_DOWNLOAD_TIMEOUT":"45",
             "OMP_NUM_THREADS":"2","OPENBLAS_NUM_THREADS":"2"}
        try:
            proc=subprocess.run([sys.executable,"-m","scripts.benchmark_stt","--worker",str(work)],
                                timeout=240,env=env,check=False)
            result_file=work/"result.json"
            data=(json.loads(result_file.read_text(encoding="utf8")) if result_file.exists() else
                  {"passed":False,"error":"Worker exited without metrics","exit_code":proc.returncode})
        except subprocess.TimeoutExpired:
            data={"passed":False,"error":"240-second wall timeout"}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    output=json.dumps(data,indent=2)
    args.output.write_text(output+"\n",encoding="utf8")
    print(output)
    return 0 if data["passed"] else 1


if __name__=="__main__":
    raise SystemExit(main())
