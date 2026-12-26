---
"@sma1lboy/rove": patch
---

[daemon] [cli] Claude sessions in a remote workspace keep the wrapper's own `--settings` while still running Bash on the remote machine, and refuse to start Claude with a clear message if the remote hooks cannot load.
