---
"@sma1lboy/rove": patch
---

[web][cli][daemon] WeChat and Lark are now each one bot's way in: what you send there goes to the bot it is connected to, and that bot answers there. Pick the bot in the bot's panel or under Connectors → Chat (`rove weixin bot <id>`, `rove lark bot <id>`). On upgrade, a WeChat or Lark that is already connected moves to the Rove bot once and its old session is archived, not deleted. A chat app with no bot tells the sender so and shows a notice in Rove. The WeChat commands `/send`, `/add` and `/new` and `rove weixin agent` are gone: ask the bot instead.
