---
"@sma1lboy/rove": patch
---

[cli][daemon][web] Add an opt-in `rove mcp` server (disabled by default) exposing the live `rove api` registry over stdio (`rove mcp`) and loopback HTTP (`127.0.0.1:7879/mcp` with Bearer token auth), defaulting to `full` mode (with optional `standard` and `readonly` restrictions), a Settings → Connectors card, and documentation in `docs/MCP.md`.
