---
"@sma1lboy/rove": patch
---

[cli] `rove machine sandbox-exec <id> ls -la` now runs the whole command in the sandbox, as ssh does, instead of only its first word; `--help` (or `-h`) prints the usage and exits 0, and an unknown flag such as `-v` is refused instead of being taken for the sandbox id.
