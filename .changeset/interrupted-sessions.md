---
"@sma1lboy/rove": patch
---

[web][tui][cli] After a reboot or a crash, Rove shows which sessions were cut off in the middle of their work. Each one says when it stopped and continues with one press, and the Inbox continues all of them together. From a shell: `rove api interrupted-list`, `interrupted-resume` and `interrupted-dismiss`.
