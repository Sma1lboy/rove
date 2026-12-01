---
"@sma1lboy/rove": patch
---

[cli] `rove --help` no longer advertises a `skill command` verb that the CLI rejects as unknown, and its verb lists for `daemon`, `machine`, `gateway` and `plugin` now match what each command actually accepts, because help reads them from the same table the commands validate against and shell completions are built from.
