---
"@sma1lboy/rove": patch
---

[web][daemon] When a bot wakes on its own it no longer opens with "this routine check found three things". It tells you the one thing that is waiting on you or about to get in your way and why it matters, skips states you did not ask about (a chat app that is not connected), and stays silent when there is nothing. Bots you already have get this when the daemon restarts. A numbered list in a chat message keeps counting after bullets nested under one of its items, where it used to start again at 1.
