---
"@sma1lboy/rove": patch
---

[tui][web][cli] A Codex profile's `settings` now go into the profile's own `config.toml`, where Codex reads them. Before, they were written into its `hooks.json` and ignored; Rove removes those copies the next time the profile starts.
