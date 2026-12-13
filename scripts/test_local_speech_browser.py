"""Run the actual WASM recognizer in Chromium using Vosk's public spoken-number WAV fixture."""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen

ROOT=Path(__file__).resolve().parents[1]
FIXTURE="https://raw.githubusercontent.com/alphacep/vosk-api/v0.3.45/python/example/test.wav"
PHRASE="one zero zero zero one"
JS="""
import {englishSpeechAvailable,startEnglishSpeech} from '/local-speech.js';
const words=[], tracks=[];
const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia=async constraints=>{
  const stream=await original(constraints); tracks.push(...stream.getTracks()); return stream;
};
const started=performance.now();
let h;
try {
  if (!await englishSpeechAvailable()) throw Error('Verified local English model missing.');
  let signal;
  const phrase=new Promise((resolve,reject)=>{signal={resolve,reject};});
  h=await startEnglishSpeech({
    onText(text,final) {
      if (final) words.push(text);
      if (words.join(' ').includes('one zero zero zero one')) signal.resolve();
    },
    onError:error=>signal.reject(error)
  });
  await Promise.race([phrase,new Promise((_,reject)=>setTimeout(()=>reject(Error('Speech phrase timeout')),30000))]);
  await h.finish();
  if(!tracks.length || !tracks.every(t=>t.readyState==='ended')) throw Error('Microphone still active.');
  await fetch('/result',{method:'POST',body:JSON.stringify({ok:true,transcript:words.join(' '),
    elapsed_seconds:(performance.now()-started)/1000,all_tracks_ended:true})});
} catch(e) {
  h?.stop();
  await fetch('/result',{method:'POST',body:JSON.stringify({ok:false,error:String(e),transcript:words.join(' ')})});
}
"""


def verify_recognition(browser, fixture):
    allowed={"/assets/speech/vosk-worker.js":"assets/speech/vosk-worker.js","/local-speech.js":"local-speech.js","/assets/speech/vosk.js":"assets/speech/vosk.js",
             "/assets/speech/manifest.json":"assets/speech/manifest.json",
             "/assets/speech/english-0.15.tar.gz":"assets/speech/english-0.15.tar.gz"}
    event=threading.Event()
    received=[]
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*unused):
            pass
        def do_GET(self):
            path=self.path.split("?")[0]
            if path=="/":
                data=b'<html><head></head><body><script type="module" src="/test.js"></script></body></html>'
                mime="text/html"
            elif path=="/test.js":
                data=JS.encode()
                mime="application/javascript"
            elif path in allowed:
                file=ROOT/"web"/allowed[path]
                data=file.read_bytes()
                mime={".js":"application/javascript",".json":"application/json",".gz":"application/octet-stream"}[file.suffix]
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type",mime)
            self.send_header("Content-Length",str(len(data)))
            policy = ("default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self' data:; worker-src 'none'" if path=="/assets/speech/vosk-worker.js" else "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'")
            self.send_header("Content-Security-Policy",policy)
            self.end_headers()
            self.wfile.write(data)
        def do_POST(self):
            if self.path!="/result":
                self.send_error(405)
                return
            received.append(json.loads(self.rfile.read(min(4096,int(self.headers["Content-Length"])))))
            self.send_response(204)
            self.end_headers()
            event.set()

    with tempfile.TemporaryDirectory() as temp:
        wav=Path(temp)/"sample.wav"
        if fixture:
            shutil.copyfile(fixture,wav)
        else:
            with urlopen(FIXTURE,timeout=25) as response:
                binary=response.read(500001)
            if len(binary)>500000: raise ValueError("Fixture size exceeded")
            wav.write_bytes(binary)
        with wave.open(str(wav)) as file:
            if file.getnchannels()!=1 or file.getsampwidth()!=2 or not 3<file.getnframes()/file.getframerate()<15:
                raise ValueError("Unexpected spoken fixture")
        with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            args=[browser,"--headless=new","--enable-logging=stderr","--disable-extensions","--disable-background-networking",
                  "--disable-component-update","--no-first-run","--autoplay-policy=no-user-gesture-required",
                  "--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream",
                  "--use-file-for-fake-audio-capture="+str(wav),"--user-data-dir="+str(Path(temp)/"chromium"),
                  f"http://127.0.0.1:{server.server_port}/"]
            if hasattr(os,"geteuid") and os.geteuid()==0:
                args.insert(1,"--no-sandbox")
            log=Path(temp)/"chrome.log"
            try:
                with log.open("wb") as stderr:
                    proc=subprocess.Popen(args,stdout=subprocess.DEVNULL,stderr=stderr)
                    try:
                        end=time.monotonic()+160
                        while not event.wait(.3) and time.monotonic()<end and proc.poll() is None:
                            pass
                    finally:
                        proc.terminate()
                        try: proc.wait(8)
                        except subprocess.TimeoutExpired: proc.kill(); proc.wait(3)
            finally:
                server.shutdown()
                thread.join(2)
            if not received or not received[0].get("ok"):
                diagnostic=log.read_text(encoding="utf-8",errors="replace")
                print("\n".join(line[:650] for line in diagnostic.splitlines() if re.search("CONSOLE|wasm|Worker|policy|model|kaldi",line,re.I))[-6500:])
                raise RuntimeError(received[0] if received else "Browser returned no speech result before timeout")
            result=received[0]
            if PHRASE not in result["transcript"] or not result["all_tracks_ended"]:
                raise AssertionError(result)
            print("LOCAL_BROWSER_ASR_RESULT="+json.dumps(result,sort_keys=True))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser",default="google-chrome")
    parser.add_argument("--fixture",type=Path,help="Existing copy of the Vosk v0.3.45 python/example/test.wav")
    args=parser.parse_args()
    verify_recognition(args.browser,args.fixture)
