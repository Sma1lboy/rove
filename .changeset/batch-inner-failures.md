---
"@sma1lboy/rove": patch
---

[api] `rove api batch` counts an item as failed when the command inside it reports a failure: a `delete --wait` whose removal failed, or a command on several sessions where one failed. Before, it counted them as succeeded, exited 0, and `--stop-on-error` went on. The warning about an inherited session now names `$ROVE_TAB_ID`.
