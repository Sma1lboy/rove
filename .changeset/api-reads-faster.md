---
"@sma1lboy/rove": patch
---

[cli] `rove api` commands on a large task list start answering sooner: they no longer load every task's prompt twice to read a few fields. `ports --all` and `repo-list` also ask the system once instead of once per process or repository, so on a machine with 40 repositories they take about 0.3 seconds instead of 3.
