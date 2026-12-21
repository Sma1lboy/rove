---
"@sma1lboy/rove": patch
---

[tui][web] Amp sessions now report working and done through a Rove plugin in `~/.config/amp/plugins/`, so the badge no longer depends on an attached screen, and Rove learns the thread id to resume it with `amp threads continue`. A session's first message is now pasted into Amp instead of passed as an argument, which Amp read as an unknown command. Amp also gets an install command: `npm install -g @ampcode/cli`.
