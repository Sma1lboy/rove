---
"@sma1lboy/rove": patch
---

[daemon][cli][web] A session that was started again no longer shows the death record of its earlier run. Before, `rove api get-task`, `rove api inspect` and the web tab rows could report a days-old SIGKILL and its terminal tail for a tab that had since been restored.
