# SFTP resilience

Keep terrain and satellite polling independent of network publication. Preserve
local render/ack order, per-server deletion guards and archive promotion.
Profile C covers interrupted delivery and restart replay. One writer owns each
local tree and remote stage. Slow disks and remote rename semantics remain risks.

- [x] Compare deployed and current scheduling and inspect logs.
- [x] Bound rclone lifetime, isolate sources and persist changed paths before cursor updates.
- [x] Check retry, shutdown, staging, restart and normal rendering with build and tests.

## Failure analysis

Version 0.1.7 awaited all server polls with Promise.all before scheduling
the next cycle. Version 0.1.8 already schedules by ID. Both awaited SFTP
from pollers and chained archive seeds. The old per-server promise chain
serialized remote operations but queued every periodic request behind an
unresolved child. There was no renderer deadline or child cancellation.
Inherited command output bypassed the logger. These are confirmed blocking
paths. SFTP only publishes files and does not supply rendering input.

Observed archive rename failures and successful retries establish intermittent
remote operation failures. They do not prove a permanent hang, competing
writers or a particular network fault. No stuck child or resource leak was
confirmed in the process sample.

## Verification and limits

Node 24 build, test type check, 63 Jest tests and Docker build passed.
A loopback rclone 1.60.1 SFTP server behind a TCP proxy exercised refusal,
a stalled transfer (2213 ms with a 2200 ms test deadline), then a dropped
connection. Retry delays were 5, 10 and 20 seconds. Neither interrupted copy
published the destination file. The next attempt recovered without restart
and matched all 5,000,000 bytes. Unit tests cover same-path rewrites, restart
replay, concurrency limits, retry timers, publication guards and local progress.

The deadline bounds remote work assuming a responsive event loop and local
filesystem. Archive creation and optional rsync remain awaited. Archive
promotion is per file and relies on remote rename support. Validate full
scan duration and backlog on representative data before rollout. No remote
deployment or long-running soak was performed. See the [configuration and
rollback notes](../../README.md#sftp-tile-publication).
