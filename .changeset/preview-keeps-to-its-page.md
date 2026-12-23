---
"@sma1lboy/rove": patch
---

[web] A dev server you preview now sees only its own pages as the referrer. A page with a service worker of its own opens again in a preview at its own `https://` or `localhost` address; a preview that shares Rove's address cannot install one. With Rove open directly, its service worker leaves preview requests to the browser.
