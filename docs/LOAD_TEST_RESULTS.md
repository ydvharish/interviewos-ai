# Load and concurrency results

The following exercises ran locally with SQLite and synthetic data. The benchmark uses an in-memory database for its repeated-session loop. The concurrency suite uses real independent connections to temporary database files.

| Exercise | Observed outcome |
| --- | --- |
| Five consecutive ten-question interviews on one account | All five completed. All fifty submissions persisted. One local run of the loop took 0.021 seconds, excluding setup, HTTP, rendering and user input. |
| Five concurrent starts for one owner | Exactly one open interview. Four requests received a conflict. |
| Two simultaneous submissions with the same ID and content | Both calls returned the acknowledged snapshot. One answer row was stored. |
| Fifth countable warning racing an answer | Atomic writes produced exactly five counted warnings and a terminated session. The submission either persisted before termination or received a conflict. |
| Correlated tab and fullscreen signals | One counted warning inside the cooldown. Camera signals remained advisory. |
| Reference-corpus execution | 630 completed one-question sessions produced 630 bounded scores and identical reports on repeat reads. |

Reproduce with `python scripts/benchmark_practice.py` and `python -m unittest tests.test_core tests.test_providers -v`. The provider suite also exercises competing owners, concurrent operation replay, shared reservations, cooldowns and bounded audio without consuming a real free quota. Hardware-level video throughput, distributed deployment, sustained HTTP throughput, browser fleet concurrency and cloud load remain unmeasured. The local timings should not be used to size a hosted service.
