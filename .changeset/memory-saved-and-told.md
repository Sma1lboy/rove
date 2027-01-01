---
"@sma1lboy/rove": patch
---

[bots] When two conversations of one bot write to its memory at the same moment, each is told what the other wrote. Before, such a line could pass as its own. `memory-save` no longer makes a memory that MEMORY.md does not list; it points to `memory-add`. A line added to the list of open things while Rove restarts is reported as saved.
