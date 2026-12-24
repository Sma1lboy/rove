---
"@sma1lboy/rove": patch
---

[web] Unsaved text in large files now survives a reload or a crash. In Safari this affected files over about 2.6 million characters with any Chinese or other non-Latin text, and in every browser files over 5 million characters. What does not fit in the browser's small storage is kept in its larger one, and is there when you open the file again. Closing or reloading right after typing in a text over a million characters asks first; if you leave anyway, the last few seconds of typing in a very large file can be missing. After a crash, at most the last 2 to 3.5 seconds of typing in such a file are missing. If you go back to 0.9.347 or older, these large drafts are not shown there; they are back once you update again.
