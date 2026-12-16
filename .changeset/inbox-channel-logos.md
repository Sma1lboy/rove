---
"@sma1lboy/rove": patch
---

[web][cli][daemon] A Webhooks channel can show its own logo in place of one of the eight icons. In Connectors → Webhooks, pick the picture tile when you make or edit a channel and choose a file; it is shown with its transparent background on the channel card, its messages and the badge in a bot's chat. A bot can set one for you with `rove inbox token edit <id|name> --logo logo.png` (a PNG of 16 to 512 pixels a side, at most 256 KB), and `--icon default` puts the inbox icon back. Messages keep the picture they arrived with.
