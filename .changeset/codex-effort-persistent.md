---
"@sma1lboy/rove": patch
---

[tui][web] Codex effort offers `persistent`, which keeps one turn working for hours. A Codex session now stays working while a command it started is still running, even if the command writes nothing for more than 10 minutes. Before, such a turn was marked finished after 10 to 20 minutes, so queued prompts, routine ticks and CI fixes could land in the middle of it.
