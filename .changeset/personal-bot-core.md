---
"@sma1lboy/rove": patch
---

[cli] `rove bot create <name>` makes a standing personal agent: a home directory under `~/.rove/bots/<id>/` with `SOUL.md` (who it is), `MEMORY.md` (what it has learned) and `AGENTS.md` (how it works), opens its pinned session and has it greet you. `rove bot install <url or path>` makes one from a bot package, such as the ones on https://rove.run/bots . `rove bot list`, `show`, `open`, `pause` and `resume` manage them, and `rove api bot-create` and `rove api bots` do the same for an agent. Every bot carries the rove skill and rules for what Rove can show you (the Browser panel, a file, a diff, a published page) and how to check which connectors are connected.
