---
"@sma1lboy/rove": patch
---

[cli] Add concurrent async batch support to `rove api`: `--task-ids` (and `--group` on `archive`/`unarchive`) for parallel multi-task `delete`, `archive`, `unarchive`, `interrupt`, `update`, and `collect`, plus a new `rove api batch` verb that runs JSON/NDJSON operations concurrently over a single daemon session by default.
