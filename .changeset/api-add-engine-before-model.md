---
"@sma1lboy/rove": patch
---

[cli] `rove api add --model` now requires an explicit engine (`--command` or `--agents`) so a model pin never launches silently on the repo default engine, and foreign-model warnings now cover Gemini, Kimi, Antigravity, plain folders, and `update --model`.
