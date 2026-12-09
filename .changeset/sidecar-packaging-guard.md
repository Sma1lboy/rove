---
"@sma1lboy/rove": patch
---

[cli] Package every sibling module imported by `pty-server.mjs` into `dist/web-ui` so the shipped PTY sidecar does not fail with `ERR_MODULE_NOT_FOUND` on startup.
