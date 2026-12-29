---
"@sma1lboy/rove": patch
---

[web][cli] A message sent from Rove to a working Antigravity session now joins the running turn after the current command, from the web, the phone, or `rove api send`. Before, Antigravity held it until the whole turn was over. Enter pressed inside Antigravity's own terminal still follows its **Queued Messages** setting. In an Antigravity bot's chat, a message or a reply is no longer shown twice for a moment.
