---
"@sma1lboy/rove": patch
---

[daemon] Rove uses less CPU while sessions wait for you. A session that finished or asks for permission has its changed-file count rechecked every 5 seconds for two minutes, and after that only while you have it open or when Git itself changes; before, every such session ran `git status` every 5 seconds for as long as it sat unread. Mostly felt on Linux and Windows, where no file watcher skips the unchanged ones.
