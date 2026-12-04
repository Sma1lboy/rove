---
"@sma1lboy/rove": patch
---

[web] [cli] [daemon] An E2B sandbox opened with a session belongs to that session. Deleting or archiving it closes the sandbox, and the web asks first, saying what is lost. Other sessions working in the sandbox no longer keep it open, and deleting or archiving them leaves it running. A session whose machine is already gone can be removed; it failed with "no machine named …".
