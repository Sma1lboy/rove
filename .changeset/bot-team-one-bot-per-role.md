---
"@sma1lboy/rove": patch
---

[web][ios] Asking a bot to start a team of bots in Rove ("在 Rove 里起这几个 bot" with a post or repository) now makes one bot per role. Before, the request could go to a worker. Each bot still needs its own approval, lead first, and the bot hands over the whole team when the last one is made.
