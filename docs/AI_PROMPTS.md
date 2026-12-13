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

The user message contains a JSON object assembled from allowlisted fields. Groq and Ollama use separate `system` and `user` messages. Gemini receives a `systemInstruction` and a separate content part. The server selects the model. Groq GPT-OSS uses low reasoning effort. The Ollama adapter requests non-streaming JSON.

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

A failed base plan can select a separately consented Gemini fallback, configured local Ollama or the offline bank. A failed follow-up leaves the prepared question available. Evaluation can be retried after cooldown with saved answers. Returned JSON is checked for structure, ID matching and numeric bounds. Factual accuracy, relevance and grading consistency require model-specific assessment.

Run the provider contract tests from the repository root and use the live benchmark with a configured model. The benchmark sends three synthetic SQL answers with opaque IDs and reports whether the detailed, partial and off-topic answers appear in that order, along with provider-reported usage. [Benchmark](../scripts/benchmark_ai.py) · [Deterministic practice benchmark](PRACTICE_BENCHMARK.md)

```sh
python -m unittest discover -s tests -p test_providers.py -v
python -m scripts.benchmark_ai --provider local
```
