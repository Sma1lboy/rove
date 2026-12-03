---
"@sma1lboy/rove": patch
---

[cli] [web] **A session can run in a fresh E2B sandbox** — `rove api add --sandbox e2b`, or `E2B sandbox` in the web composer's machine chip, starts an E2B cloud sandbox, installs Rove and clones the repo there, and runs the agent on this machine with its files and commands in the sandbox, like a session on another machine. Deleting the session kills the sandbox. It needs `E2B_API_KEY` in the environment or `~/.env`.
