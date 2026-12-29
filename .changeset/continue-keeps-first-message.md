---
"@sma1lboy/rove": patch
---

[web] [cli] "Continue in another engine" on a session that never got an answer opens with the message you started it with, attachments included, instead of "Transcript not found". A start that fails on the New session page no longer also raises a toast over the send button. `rove api tab-revive` and `send` name the next step for the failure they report (sign in, install, wait for the limit) instead of always pointing at the launch command.
