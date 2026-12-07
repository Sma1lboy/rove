---
"@sma1lboy/rove": patch
---

[tui] [web] [cli] Qoder CLI sessions report their whole turn through hooks: working, done, failed and waiting for permission no longer depend on reading the screen. A session's first prompt now opens Qoder CLI's interactive screen instead of running once and exiting, and you can pick a model and a reasoning effort, start with permissions bypassed, and resume or fork a conversation when a tab is reopened. Rove follows `QODER_CONFIG_DIR` for Qoder's settings.
