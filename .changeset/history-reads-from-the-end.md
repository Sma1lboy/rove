---
"@sma1lboy/rove": patch
---

[web][cli] Opening a long Claude or Codex conversation reads only its end: the 117 MB session that took 200 ms to open now takes 15 ms, and paging back or picking up new messages reads only the part you asked for. `read-output` history messages now carry a stable `index`, and these engines no longer report `totalMessages`.
