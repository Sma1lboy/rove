---
"@sma1lboy/rove": patch
---

[cli][daemon] Workflow scripts are shorter: `await agent("…")` returns the answer itself, checked against a JSON Schema when you give one. `parallel([() => …])` runs different jobs together and `pipeline(items, …)` sends each item through its steps without waiting for the slowest. A step that fails can be handled in the script, and the rest goes on. Rove's agent skill now has a guide for writing workflows, and scripts you already have keep working
