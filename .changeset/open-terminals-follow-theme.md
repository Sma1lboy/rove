---
"@sma1lboy/rove": patch
---

[web] A Codex session that is already open now follows a theme switch. Its input box and panels used to keep the colours of the theme it started in, such as a dark box on a light page. Rove now tells the program the colours changed, and Codex redraws in the new theme. Claude Code does the same when its theme is set to `auto`.
