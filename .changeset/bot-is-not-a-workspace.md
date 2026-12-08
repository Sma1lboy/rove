---
"@sma1lboy/rove": patch
---

[web][tui] A bot named like a repository's directory (a bot called "Rove" beside a `rove` checkout) is no longer shown or picked as that workspace. On the web, search and Inbox label a bot's session "Bots", and the Sessions page, the new-session default folder and the Bots header no longer treat a bot's home as a project. In the terminal, bots sit under one "Bots" header, the workspace header keeps its directory name, and Kanban, Issues and the routine composer no longer list a bot's home. In WeChat, `status <name>` and `add <name>` resolve a name to the repository, never to a bot's home.
