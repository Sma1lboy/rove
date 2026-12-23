---
"@sma1lboy/rove": patch
---

[web][tui][cli] A repo with no remote is shown by its folder name instead of `root:` and a long hash, in a machine's repo list on the web and in `rove machine primary`. `rove api repo-list` adds a readable `name`. When two repos share a folder name, Rove adds as many parent folders as it takes to tell them apart, including in search results, the inbox, routines and confirmations.
