---
"@sma1lboy/rove": patch
---

[daemon][cli] After a PTY host restart, frozen tabs now start a few at a time (the one you are viewing first) instead of all at once. New opt-in `engine.idleEvictAbove` freezes and stops the least recently active idle engines once more than that many run; opening the tab or `send --tab` resumes them.
