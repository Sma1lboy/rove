---
"@sma1lboy/rove": patch
---

[web] Over Rove's relay, a local page in the Browser panel now opens at an address of its own under `preview.rove.run`: links, browser storage, cookie logins and hot reload work. If that address doesn't load, the panel says so. With a relay of your own, set the address with `--relay-preview-host '*.previews.example'`; without it, the panel says where to open the page instead.
