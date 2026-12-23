---
"@sma1lboy/rove": patch
---

[web] An engine only another computer has stays picked when you leave the tab and come back. It used to switch to the default engine, and the session started with that one.
[web] Starting from another computer's branch works when this computer has an unpushed branch of the same name in a folder of the same path. It was refused with "no remote has".
[web] **Retry with edited prompt** for a session on another computer starts from the same base branch as before. It started from the default branch without saying so.
[web] A form or page you open right after loading Rove no longer closes by itself when the open session's tabs arrive late, as they do from another computer.
[cli] `UNPUSHED_BASE` names the folder on this computer it checked, and how to use the branch the other machine already has.
