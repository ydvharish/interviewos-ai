# AI evaluation results

The shipped reproducible benchmark measures the local practice flow on 30 synthetic technical profiles and 90 reference questions. It bypasses paid APIs and uploads no recordings. Full fixtures, conditions and mean scores are in [the practice benchmark](PRACTICE_BENCHMARK.md).

| Measure | Result |
| --- | --- |
| TXT skill extraction on labeled synthetic profiles | 30/30 exact matches |
| Local generated question batches | 900 questions, 0 within-batch duplicates |
| Strict custom text and repeatable report reads | 630/630 exact on both measures |
| Reference answer scored above the partial answer | 90/90 |
| Reference answer scored above unrelated text | 90/90 |
| Reference answer scored above a deliberately mistaken answer | 87/90 |
| External calls, billed tokens and audio uploaded in the practice-corpus benchmark | 0 |

These fixtures reuse reference vocabulary. Lexical overlap, examples and reasoning markers drive local scores. Three reference-versus-mistaken comparisons failed to produce the desired strict ordering. The local rubric abstains from assigning technical correctness or clarity. A matching skill label also does not prove a question's semantic relevance. See the [delivery report](DELIVERY.md) for the separate local-model run. Human grading agreement, hallucination frequency and live cloud capacity remain unmeasured.

Run `python scripts/benchmark_practice.py` for the corpus. After configuring a provider, invoke `python -m scripts.benchmark_ai --provider local` for a bounded live three-answer ranking and measured usage if the provider returns it. Supported opt-in cloud selections are `groq` and `gemini`. Keep account limits configured before using them.
