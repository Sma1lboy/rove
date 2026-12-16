---
"@sma1lboy/rove": patch
---

[cli][daemon][web][tui] Internal architecture cleanup with no user-facing behavior changes: broke all static import cycles and 2-cycles across the monorepo, consolidated duplicated helpers into shared leaf modules, split long orchestration functions into staged helpers, and layered `rove-daemon/src/daemon`, `rove-api/src/cli/api`, `rove-bridge/src`, and `rove-web/src` into domain subdirectories while preserving all package export paths.
