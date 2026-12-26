---
"@sma1lboy/rove": patch
---

[cli] [web] Bots stay running across updates that leave their engine code unchanged. When an update does need a restart, the bot finishes closing before it resumes the same conversation. `rove api inspect` shows why a session ended.
