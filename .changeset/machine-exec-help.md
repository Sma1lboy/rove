---
"@sma1lboy/rove": patch
---

[cli] `rove machine exec --help` (or `-h`) now prints the usage with examples and exits 0 instead of failing with "unknown flag". A `--help` after the machine alias still goes to the command you run there.
