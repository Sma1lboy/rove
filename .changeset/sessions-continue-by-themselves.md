---
"@sma1lboy/rove": patch
---

[web] A session that a restart or an engine crash cut off mid-turn now continues by itself: about ten seconds later Rove reopens its own conversation and sends one message, three sessions at a time. Sessions that were resting are left alone and no longer fill the Inbox after a restart. Rove leaves a session for you and says why when it was waiting for your answer, when it is interrupted again within ten minutes and before the continued turn has ended, on the third outage in half an hour, or when its engine opens on a login, trust or update menu. **Not yet** cancels during the wait, and **Continue** never starts a new conversation in place of the original. Turn it off in Settings → General (`sessions.autoContinue`).
