---
"@sma1lboy/rove": patch
---

[web][cli][daemon] A bot sees what is waiting on you and stays awake. `rove api context --text` works without `--repo` and lists every workspace's open questions, so a bot's check-in no longer stays quiet while a session waits on your decision. A bot whose engine exited starts again in the same conversation when a check-in, your message or another session reaches it, instead of failing every check-in. Saving `SOUL.md` or `MEMORY.md` in the Bot panel tells a running bot to read it again. A bot row counts a worker stuck on a permission prompt as waiting on you, like the Bot panel does. A failed routine's Inbox row keeps the start of the error, not only its end.
