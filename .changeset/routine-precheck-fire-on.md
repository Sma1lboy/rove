---
"@sma1lboy/rove": patch
---

[cli][daemon] Routines can now run only when their precheck changes instead of on every passing check: `--precheck-fire-on change` (exit state or output differs from last time), `recover` (it was failing and now passes) or `break` (it was passing and now fails). Each precheck and `--script` sees the last result as `ROVE_PRECHECK_PREV_STATE`, `_EXIT`, `_STDOUT` and `_AT`, and the session prompt shows the before and after output. Existing routines keep the old behaviour.
