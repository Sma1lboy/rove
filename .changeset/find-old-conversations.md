---
"@sma1lboy/rove": patch
---

[web][tui][cli] Searching what was said now finds a session's earlier conversations (before `/clear`) and its closed tabs, and in rove-web opening one shows that conversation at the matching message. Search words can come in any order; exact phrases are listed first. `rove api read-output --session <id>` reads an earlier conversation.
