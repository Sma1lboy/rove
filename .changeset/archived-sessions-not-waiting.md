---
"@sma1lboy/rove": patch
---

[cli] `rove api context` no longer lists archived sessions, so a dead archived session can't sit in waiting-on-you and push the sessions that need you past `--limit`. Their open questions still show under gates.
