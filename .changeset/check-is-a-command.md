---
"@sma1lboy/rove": patch
---

[cli] A read-only MCP client can no longer make Rove run a command: `integrate --check` is refused, and `discover-adoptable`, which runs git in any folder it is given, now needs `standard` mode. Another machine cannot use `integrate --check` either once you deny it terminals (`rove machine inbound deny terminals`). Asking whether branches merge, without `--check`, still works for both. A pull request whose base branch has a name like a git option no longer passes that option to `git diff`.
