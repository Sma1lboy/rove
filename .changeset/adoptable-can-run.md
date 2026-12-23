---
"@sma1lboy/rove": patch
---

[cli] After `rove machine inbound deny terminals`, another machine can no longer use `discover-adoptable` here. It runs git in a folder the caller picks, and a folder committed to a repository could name a program for git to run.
