---
"@sma1lboy/rove": patch
---

[cli] `rove api add --model opus` without `--command` no longer starts the wrong engine when your default engine is another one. It is refused, and the error gives the same command with the right engine. `routine-create`, `routine-update` and `bot-create` do the same. The Rove skill now tells agents to name both the engine and the model for every session they start.
