---
"@sma1lboy/rove": patch
---

[daemon] **The terminal host no longer stops itself while starting, and a failed terminal write is reported** — on a busy machine the host could shut down during startup before it had written its pidfile. `rove api send`, `interrupt` and new tabs now fail when the bytes never reached the terminal instead of reporting success.
