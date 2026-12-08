---
"@sma1lboy/rove": patch
---

[web][daemon] After answering a WeChat or Lark message through its send command, the bot ends its turn with `[quiet]` instead of repeating the reply in Rove's chat, unless sending failed or it has extra context for Rove. Headless live state and the web transcript keep `[quiet]` out of the chat and drop verbatim follow-up echoes.
