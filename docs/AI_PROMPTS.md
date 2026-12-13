# Interview prompts and response contracts

The server implements three model operations under the prompt version **InterviewOS v1**. The interview controller chooses the operation and interprets the response. The prompt strings, context builder and validators live together in [backend/providers.py](../backend/providers.py). The actual call sites are in [backend/app.py](../backend/app.py).

## When a model runs

| Operation | Trigger | What the model receives | Output budget |
| --- | --- | --- | ---: |
| `questions` | A provider-backed automatic or hybrid interview needs its base questions. The controller requests only the number of automatic slots. | Target role, category, level, skill labels and the desired count. One prompt covers technical, behavioral, project, scenario and mixed categories through the category field. | 1,250 tokens |
| `followup` | After an answer is saved, the controller has an eligible follow-up slot. | The preceding question, the candidate's answer, its skill and the interview context. | 350 tokens |
| `evaluation` | A completed or terminated interview has submitted answers eligible for review. An explicit evaluation retry can use the same saved answers. | One batch of question IDs, question texts, skills, answer excerpts and any reference answers or grading criteria. | 2,400 tokens |

In a strict custom interview, the controller asks the supplied questions directly. Resume parsing and job-description skill extraction run locally. The report renderer, score aggregation and PDF export use stored data. Camera, warning, timer and answer-saving events consume zero generation calls. Transcription has a separate audio adapter and quota. The development mock returns labeled fixtures.

## Prompt assembly

The system message identifies the model as a professional mock interviewer. It establishes role, level and scope, treats submitted material as untrusted data, and requires a JSON response. It also instructs the interviewer to keep expected answers hidden and avoid asking for sensitive personal information. The operation-specific instruction follows this shared text.

The user message contains a JSON object assembled from allowlisted fields. Groq and Ollama use separate `system` and `user` messages. Gemini receives a `systemInstruction` and a separate content part. The server selects the model. Groq GPT-OSS uses low reasoning effort. Ollama receives an operation-specific JSON Schema, a fixed seed of 42 and temperature zero. Its question schema requires the requested plan length. Its evaluation schema requires a feedback entry keyed by each submitted question ID. The adapter converts those entries into the same feedback list used by the other providers and runs the application validators. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)

| Input | Maximum sent per field |
| --- | --- |
| Role, difficulty, category and skill in shared context | 120 characters each |
| Generation plan | 1–25 questions, up to 20 skill labels of 60 characters |
| Follow-up | 450 question characters and 850 answer characters |
| Evaluation | 1–25 answered items, up to 128 characters per ID, 240 per question and 45 per skill |
| Evaluation answer excerpt | `max(140, min(950, floor(4000 / answer_count)))` characters per answer |
| Reference material | Up to 350 characters per expected answer, additionally bounded by the answer excerpt limit. Up to four criteria of 80 characters each, or one 200-character criterion string. |

String cleanup replaces email-like text and long number patterns. Raw resume files, addresses from resume parsing, full job descriptions, previous turns unrelated to the operation, webcam frames and warning histories are outside the message schema. Candidate free text can still contain identifying details. References and grading criteria remain candidate-supplied evidence.

## Output validation

| Operation | Required result | Validation before applying it |
| --- | --- | --- |
| `questions` | `{"questions":[{"question":"…","skill":"…"}]}` | Exactly the requested number, unique question text with case ignored, at most 1,200 characters per question and 100 per skill. The adapter also accepts `text` as a question field. |
| `followup` | `{"question":"…","skill":"…"}` | Same nonempty question and skill checks. The interview controller selects the slot that may be replaced. |
| `evaluation` | `{"feedback":[{"question_id":"…","dimension_scores":{…},"feedback":"…"}],"summary":"…"}` | Exactly one item for every expected question ID. All five dimensions must be present. Each value is an integer from 0 to 100 or JSON null. Per-item feedback and summary must each be nonempty and at most 2,000 characters. |

The dimensions are **technical correctness**, **depth**, **problem solving**, **relevance** and **clarity**, represented by `technical_correctness`, `depth`, `problem_solving`, `relevance` and `clarity`. The controller persists validated per-question feedback. The current report path computes its own aggregate and presentation. Although the model must return a summary to satisfy the adapter contract, the controller does not persist that free-form summary.

## Failure and verification

A failed base plan can select a separately consented Gemini fallback, configured local Ollama or the offline bank. A failed follow-up leaves the prepared question available. Evaluation can be retried after cooldown with saved answers. The ledger extracts reported metering independently of completion text, including when a response has missing choices, invalid JSON inside the completion, or an HTTP error body carrying usage. Missing metering remains unknown. Returned JSON is checked for structure, ID matching and numeric bounds. Factual accuracy, relevance and grading consistency require model-specific assessment.

Run the provider contract tests from the repository root and use the live benchmark with a configured model. The benchmark sends three synthetic SQL answers with opaque IDs and reports whether the detailed, partial and off-topic answers appear in that order, along with provider-reported usage. [Benchmark](../scripts/benchmark_ai.py) · [Deterministic practice benchmark](PRACTICE_BENCHMARK.md)

```sh
python -m unittest discover -s tests -p test_providers.py -v
python -m scripts.benchmark_ai --provider local
```

### Optional Linux model and interview benchmark

From the repository root on a disposable Linux/amd64 host with Docker, Python 3.10+, curl and GNU timeout, run:

```sh
timeout --kill-after=15s 10m bash scripts/ci_local_model.sh
```

This test pins the official `ollama/ollama:0.6.8` Linux/amd64 image by full manifest digest. It pulls one 398 MB **Qwen2.5 0.5B Instruct Q4_K_M** model, published under **Apache License 2.0**, and checks its manifest against the digest prefix on the model card. The Docker image itself is approximately 1.63 GB compressed. The API listens only on host loopback and cloud AI is disabled. [Docker manifest](https://hub.docker.com/layers/ollama/ollama/0.6.8/images/sha256-6697852aa235e8fb4e1e77cfab9bbf70d51d3760cb0d266e9fb43cf2b8e44f66?tab=layers) · [Ollama model and license](https://ollama.com/library/qwen2.5:0.5b-instruct-q4_K_M) · [Original Qwen model card](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct)

First, the production adapter receives one synthetic testing question and answer. A pass requires validated question and skill fields, exactly one completed ledger claim and positive provider-reported input and output token counts. The `CI_LOCAL_MODEL_RESULT=` log line records the generated question, complete model digest, usage and elapsed time from the start of generation through adapter validation, excluding downloads.

Next, the same running model serves a **three-question automatic interview**. A fresh, temporary HTTP application registers a synthetic local account, starts local-mode practice, saves three fixed answers, and retrieves the completed session and report over loopback. Cloud processing and proctoring are disabled. The benchmark checks each saved answer against both records and measures only model operations belonging to this interview. A malformed model response can trigger normal application fallback. The `CI_LOCAL_INTERVIEW_RESULT=` line reports this through the question sources, actual scoring engine, per-operation schema status and notices. Its exact interview token totals appear only if the provider returned metering for every dispatched operation. Missing counts stay null. A pass confirms answer retention and at least one metered local inference.

This sample measures one short workload with a small local model. It does not establish the accuracy or cloud cost of a standard ten-question interview. On exit the script removes its container, anonymous volumes and temporary ledgers. [Full interview measurement](../scripts/benchmark_local_interview.py)
