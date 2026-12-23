---
"@sma1lboy/rove": patch
---

[web][tui][cli][daemon] A session that stops to wait for you no longer sits there unnoticed. When one subagent asks for approval while another keeps working, the session stays marked as waiting, and `rove api send` no longer types into the open prompt. The session that dispatched it gets one message saying which session waits, for what and how to see it; the same goes for a session that is signed out or stops on an error. Codex failures now carry their reason, a Codex usage limit resumes by itself, and engines that only show a prompt on screen are noticed without the terminal open.
