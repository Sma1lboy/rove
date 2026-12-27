---
"@sma1lboy/rove": patch
---

[web] [cli] Daytona joins E2B as a cloud sandbox. Connect it in Connectors → Daytona, open one with `rove machine sandbox new daytona`, `rove api add --sandbox daytona` (medium 2 cores / 4 GB by default, `--sandbox-size small|medium|large` changes it), or pick **New Daytona sandbox** in the web composer. Sessions keep the same lifecycle as E2B: archiving or deleting the owner session closes the sandbox, it stops itself after an hour idle, and a failed close warns that Daytona may still be charging you. Dispatch warns when the GitHub token opt-in is off, because branches then cannot be pushed.
