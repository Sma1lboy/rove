---
"@sma1lboy/rove": patch
---

[web] Installing Rove takes about 6 MB less disk. The phone's relay client reuses the web client's fonts, pictures and terminal engine instead of shipping its own copy, and old `.woff` font fallbacks are gone because every supported browser reads `.woff2`.
