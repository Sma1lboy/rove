---
"@sma1lboy/rove": patch
---

[web] Chat no longer drops a reply's text when the engine writes several messages at once. A paragraph before a tool call could go missing for good, leaving only the tool call and what came after it.
