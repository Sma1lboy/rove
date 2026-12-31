---
"@sma1lboy/rove": patch
---

[web] Pages in the Browser arrive the way the dev server sends them: files that are always compressed load, pages that are not in UTF-8 are readable, a page sent in parts shows its first part at once, and an app's own requests no longer get Rove's script in the answer. On your own network, uploads can be up to 100 MB.
