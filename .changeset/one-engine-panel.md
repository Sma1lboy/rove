---
"@sma1lboy/rove": patch
---

[web][cli] Every place that picks an engine now shows one panel with the engine, its model and its reasoning effort: new sessions, forks, handoffs, Compare engines, bots, routines, Kanban and the message box, on desktop and phone. It opens on what you last used with that engine. A running session can change model or effort from the message box or its **Change engine** menu item: the engine restarts and the same conversation reopens, either after the current answer or right away once you confirm. Waiting for the answer shows as a queue entry you can cancel, and queued messages go out after the engine is back. `rove api tab-engine` does the same from a shell. A bot moved to another engine no longer keeps the old engine's effort.
