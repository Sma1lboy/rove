---
"@sma1lboy/rove": patch
---

[web] A web terminal no longer loses most of a large burst of output (like `cat` of a 50MB log) or flickers through repeated full-screen resets: the bridge now holds output while the page catches up, and only falls back to one screen snapshot when the page stalls or the backlog passes about 48MB.
