---
"@sma1lboy/rove": patch
---

[web] A message you send from WeChat or Lark shows in the session's chat as your bubble with a "You · WeChat" / "You · Lark" label, holding only what you wrote. A message from someone you allowed shows on the left under their id, and reaches the agent as `[WeChat from <id>]` so it can tell them from you. What the agent sent back through `rove weixin send` or `lark-cli im +messages-reply` reads as its answer, marked "Sent to WeChat" / "Sent to Lark", instead of sitting inside a tool call.
