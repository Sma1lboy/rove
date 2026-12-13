---
"@sma1lboy/rove": patch
---

[tui][web][cli] OpenCode 2.x sessions report their activity again. OpenCode 2 had refused Rove's activity plugin and showed a "Plugin failed" popup on every start, so the sidebar couldn't tell whether a session was working, done or waiting on you. Rove now writes the plugin in the form OpenCode 1.3.4 and later can load. Older OpenCode builds keep the previous form. A task created with `--prompt` on OpenCode 2 now sends its brief, where before the brief sat unsent in the input box.
