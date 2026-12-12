---
"@sma1lboy/rove": patch
---

[cli] `rove api add --parent` and `update --parent` (also `--group`) now refuse an archived parent, or a child of an archived tree, with PARENT_ARCHIVED instead of creating tasks the sidebar hides. Implicit nesting under an archived caller falls back to top level.
