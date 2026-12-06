---
"@sma1lboy/rove": patch
---

[tui] The sidebar now redraws only the row whose session changed. Before, every engine status update from a streaming session redrew about 30 sidebar rows, several times a second.
