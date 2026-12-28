---
"@sma1lboy/rove": patch
---

[web] [cli] In Rove Desktop, an agent can take a whole publishing flow through the built-in browser. A sign-in window opens as its own tab and reports back to the page that opened it; before, it replaced the page. `rove api web batch` has an `upload` action, clicks and keys also work in a hidden tab, and a step that had no effect is an error instead of `ok`. Links that open a new window get their own tab for you too.
