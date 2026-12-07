---
"@sma1lboy/rove": patch
---

[daemon][tui][web] Rate-limited sessions no longer share the blinking amber `waiting` mark with `AskUserQuestion` and permission prompts. A rate limit or billing error with no scheduled auto-resume now shows the red `error` mark, while a rate limit with an armed `quotaResume` timer shows a static muted `paused` mark (`||` dots in web, `⠶` / `◷` in TUI).
