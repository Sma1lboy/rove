---
"@sma1lboy/rove": patch
---

[web] [cli] A message sent to a Claude session goes out at once when Claude shows a grey suggested message in its input box. Before, each such message waited 5 seconds. A message that must not be added to a half-typed draft is now also refused when Claude's box holds one.
