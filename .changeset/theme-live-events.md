---
"@sma1lboy/rove": patch
---

[web] A theme package's `activity` now gets each engine event (a tool call starting or ending, a turn finishing, a subagent starting or stopping) within a second of the engine reporting it, where it used to wait for the session's row to change or a 15-second poll. The `zen` example's garden draws on it: a stone sits as far from its repo's centre as its session has been quiet, each tool call ripples from its stone as it happens, and a subagent still out is a pebble beside it. The daemon publishes the events on a new `engine.event` channel.
