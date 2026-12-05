---
"@sma1lboy/rove": patch
---

[tui] Defer OpenTUI `FFIRenderLib` initialization until `resolveRenderLib()` so TUI startup no longer runs an eager top-level `dlopen` before `setRenderLibPath()`.
