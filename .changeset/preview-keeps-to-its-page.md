---
"@sma1lboy/rove": patch
---

[web] A dev server you preview now sees only its own pages as the referrer. A page's own service worker runs in a preview at its own `https://` or `localhost` address, and is unregistered when the preview opens again after Rove was closed, with storage and login kept; a preview that shares Rove's address cannot install one. A preview that asks for access again no longer ends up blank at times in WebKit. With Rove open directly, its service worker leaves preview requests to the browser.
