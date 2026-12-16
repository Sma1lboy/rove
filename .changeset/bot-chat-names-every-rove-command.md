---
"@sma1lboy/rove": patch
---

[web] In a bot's chat, every Rove command it runs reads as what it does, in English and Chinese: all `rove api` verbs and the `inbox`, `bot`, `mod`, `weixin`, `lark` and other subcommands. A call that failed keeps its name and shows the error when opened, and text that only mentions a command is no longer read as running it.
