---
"@sma1lboy/rove": patch
---

[web] The Chat tab no longer shows an engine's harness notices as raw XML said by "You". A message such as a background command's completion notice is now one quiet line (what it is, its status in colour, its summary) that opens to its fields. Tool calls read shorter too: a shell command drops its leading `cd … &&` and `VAR=…`, a heredoc shows as its line count, and long paths show by their last three segments. A call that was shortened opens to the whole command, which is also in its hover text.
