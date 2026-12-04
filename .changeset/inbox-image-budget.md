---
"@sma1lboy/rove": patch
---

[web] Inbox pictures can be real screenshots and photos: a message may carry about 700 KB of them (the hosted relay now takes 1 MB per request), and each token may send 4 MB of pictures an hour before it is told to wait. Pictures are kept as files, load one by one, and an agent given the message gets their paths.
