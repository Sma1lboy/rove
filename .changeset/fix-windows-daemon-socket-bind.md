---
"@sma1lboy/rove": patch
---

[daemon] Fix daemon startup failing on Windows with `EACCES` when `stat()`ing the staged AF_UNIX socket file: `listenOnUnixSocket` now probes and clears stale sockets under lock and binds directly to `daemon.sock` on `win32` instead of staging through a temporary socket file.
