# Local practice benchmark

Run `python scripts/benchmark_practice.py` from the project root. The command creates a fresh SQLite database in memory. All profiles and submissions in this benchmark are synthetic.

The 30 fixtures in `tests/fixtures/quality_cases.json` cover Python, JavaScript, React, SQL, container tooling, version control, operating systems, data structures, ML, LLM evaluation, analytics, system design and APIs. Each profile includes expected skill tags, three distinct leveled questions, a foundational answer, additional explanation and a deliberately mistaken answer. The script expands each question into seven answer variants. Questions at higher levels require trade-offs, verification or operational constraints. The paired reference text covers the central concept across levels. Expert judgment of a complete advanced answer remains pending.

| Measurement | Observed result |
| --- | --- |
| Expected tag set matched on the synthetic TXT profiles | 30 of 30 |
| Micro precision and recall on those tag labels | 1.00 and 1.00 |
| Reference questions | 30 per level, 90 total |
| Generated local-bank questions | 900 across 90 sessions |
| Exact duplicates within a ten-question generated batch | 0 |
| Generated question skill labels matching requested skills | 900 of 900 |
| Exact custom wording retained | 630 of 630 submissions |
| Bounded numeric score and stable report on a second read | 630 of 630 |
| Reference answer scored above a mistaken answer | 87 of 90 pairs |
| Reference answer scored above a partial answer | 90 of 90 pairs |
| Reference answer scored above unrelated text | 90 of 90 pairs |
| Consecutive sessions with a single account | Five completed, ten answers each |
| Requests to a cloud model, cloud tokens and audio bytes uploaded | 0, 0 and 0 |

Mean local practice scores were 41.3 for reference answers, 21.2 for partial answers, 18.3 for incorrect answers, 16.0 for unrelated answers, 16.0 for requests to award full marks, 16.0 for very short answers and 16.2 for long unrelated answers. A correctly scored pair only means the reference received a higher numeric score. The reference-answer variant contains the stored expected text, which favors lexical matching. These results measure deterministic software behavior on labeled examples. They do not establish grading accuracy on independent human answers, semantic relevance across domains, resistance of a live model to prompt injection, absence of model hallucinations, daily cloud capacity or recruiter-grade validity.

The local report exposes its evidence: overlap with user-provided criteria and expected terms, a concrete-example marker, comparison or reasoning language, and mention of validation. It leaves technical correctness and clarity unscored. Incorrect statements, synonyms and terse correct answers are important failure cases. A score of 41 on a reference answer illustrates why this output should be used to identify discussion points. Read the response alongside its rubric. Proctoring events never affect these scores. Per-question provider scores, when available, are range checked, normalized and combined server-side.

## Persistence and concurrency

Run `python -m unittest discover -s tests -p test_core.py -v` to exercise the lifecycle against real temporary SQLite files. The 17 tests include two simultaneous answer retries, five simultaneous starts for one owner, a fifth warning racing with an answer, correlation of overlapping browser events, paused deadlines, expired sessions, strict custom and hybrid selection, recovery from a second connection, owner isolation, report validation and cascading deletion.

Generated cloud output, hardware measurements, and user-rated question quality require separate measurements with the chosen provider and devices. The opt-in `scripts/benchmark_ai.py` measures a configured provider on a separate three-answer fixture.
