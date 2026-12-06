---
"@sma1lboy/rove": patch
---

[web] A page opened while Rove's web client was being rebuilt or updated no longer stays half-loaded for hours. A file the server could not find was being cached by the browser and by a tunnel such as Cloudflare, so sessions kept failing to open after the file was back; such answers are now never cached.
