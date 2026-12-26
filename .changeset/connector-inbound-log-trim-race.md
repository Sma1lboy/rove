---
"@sma1lboy/rove": patch
---

[daemon][web] **Connector messages written at once keep their sender** — two processes recording into the connector inbound log while it trims itself no longer overwrite one another's newest line.
