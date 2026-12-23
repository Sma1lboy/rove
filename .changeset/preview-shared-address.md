---
"@sma1lboy/rove": patch
---

[web] On your own https domain without `--preview-host`, a local page now opens in a sandbox: requests and live sockets work, browser storage doesn't, and some pages show only in part. The Browser panel says so. Give previews their own names with `--preview-host 'preview-*.example.com'` to get everything back.
