---
"@sma1lboy/rove": patch
---

[web] On your own https domain without `--preview-host`, a local page now opens in a sandbox: requests and live sockets work, browser storage and local pages embedded in the page don't, and other parts may be missing. The Browser panel says so. Give previews their own names with `--preview-host 'preview-*.example.com'` to get everything back.
