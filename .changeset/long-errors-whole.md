---
"@sma1lboy/rove": patch
---

[api] A long error or partial result of a `rove api` command arrives whole when it is piped. Before, it was cut at 64 KB, so it was not valid JSON.
