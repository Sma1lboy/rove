---
"@sma1lboy/rove": patch
---

[web] Unsaved text in a large file now survives a reload or a crash. In Safari this affected files over about 2.6 million characters with any Chinese or other non-Latin text, and in every browser files over 5 million characters. After a crash, at most the last 3.5 seconds of typing are missing. If you close or reload right after typing, the browser may ask first; if you leave anyway, the last few seconds can be missing. If the browser's storage does not answer, the page says that unsaved text may be missing and keeps what is stored. In a private window, unsaved text lasts only while the browser is open. If you go back to an older Rove, these large drafts are not shown there; they are back once you update again.
