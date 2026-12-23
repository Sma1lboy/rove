---
"@sma1lboy/rove": patch
---

[web][tui] A very large new file in a session no longer makes Rove run out of memory. The file is listed without a line count, and diffs leave out its text. Search skips files over 128 MB, and says so in the browser.
