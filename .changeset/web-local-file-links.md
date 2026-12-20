---
"@sma1lboy/rove": patch
---

[web] A chat link to a file on this computer, like `[report](/Users/me/report.md)`, shows as a file badge instead of raw Markdown. A file inside a session opens in the side panel (a trailing `:12` line number is ignored); a file outside every session shows its name, the full path on hover, and copies the path when clicked. Bot sidebar and group lines also drop such links' syntax when the path is in `<angle brackets>`.
