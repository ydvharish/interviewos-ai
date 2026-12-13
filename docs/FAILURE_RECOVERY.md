# Failure recovery

## Interview state

```mermaid
stateDiagram-v2
    [*] --> Active: Create session
    Active --> Active: Accept answer or event
    Active --> Paused: Pause
    Paused --> Active: Resume and extend deadline
    Active --> Completed: Final answer, finish or deadline
    Paused --> Completed: Finish
    Active --> Terminated: Fifth countable warning
    Completed --> [*]
    Terminated --> [*]
```

The server checks the deadline on state reads and writes. A terminated or completed interview accepts exact retries of acknowledged submissions while refusing new answers. Pause freezes the remaining time. A partial report is available from persisted records even if optional provider evaluation fails.

| Condition | Recovery and durability |
| --- | --- |
| Refresh or transient network loss | The browser retains the draft or queued submission in IndexedDB. Retry with the original account and submission ID. Successful acknowledgment removes the queued item. |
| Response lost after a committed write | Replaying the same ID and content returns the existing result. Reusing that ID with changed content returns a conflict. |
| Another tab advanced the question | The server rejects a stale question. Reload the latest snapshot. Export queued work if the session has already finalized. |
| Expired authentication | Sign in to the same account, reopen the saved session and synchronize. Queued content remains scoped to that account. |
| Database write interruption | An interrupted transaction rolls back. Retry the same operation ID after storage recovers. A completed transaction is read back from SQLite. For a lost database volume, restore a verified backup. |
| Camera or microphone unavailable | Text submission remains available. Camera observations are advisory. Resource release and hardware-specific behavior require a compatible browser and device. |
| Quota denied or provider unavailable | The offline question bank supports starting or continuing practice. The provider layer reports availability and uses configured admission rules. Submitted answers survive a subsequent provider error. |
| Evaluation fails or returns invalid scores | The local report remains available. A later evaluation retry uses saved answers. The server validates score bounds and question IDs before writing an evaluation. |
| Warning five and answer arrive together | Serialized SQLite transactions decide which action commits first. The server preserves earlier answers and writes the termination reason. |
| Local profile or server file deleted | Exported transcripts/reports and backups are the recovery sources. Browsers can evict offline storage. |

The core tests cover same-ID retries, second-connection recovery, deadline expiry, pause, five-warning races, nested rollback, invalid evaluations, access isolation and cascading deletion. Browser-specific queues and their retention rules are documented in [device-only recovery](OFFLINE.md). Provider limits and cooldown behavior are documented in [the quota audit](FREE_TIER_AUDIT.md).
