---
"@sma1lboy/rove": patch
---

[web] A file opened with `rove api panel-show --view files --path` is read again when it changes on disk, so a page an agent keeps rewriting stays current without another `panel-show`.
