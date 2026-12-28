---
"@sma1lboy/rove": patch
---

[cli] The Rove skill now tells an agent how to bring sessions back after a crash, a restart or a reboot: `rove api interrupted-resume --all` reopens every session that was cut off mid-turn and tells it to continue. Before, the command was only in a flag table, so an agent asked to recover reopened sessions one at a time.
