# Events and calling back into Rove

Subscribe to async host events in `rove-plugin.toml` and call back into Rove through `$ROVE_BIN_PATH` or the daemon socket.

![rove-daemon emits an async event without blocking the host, spawns the plugin command with ROVE_PLUGIN_EVENT_JSON, and the plugin optionally calls back via ROVE_BIN_PATH or ROVE_SOCKET_PATH](assets/reference/plugin-event-loop.svg)

## Event catalog

Events are async observers; your command cannot block or alter what happened. The JSON envelope arrives in `ROVE_PLUGIN_EVENT_JSON`. Full schemas and engine coverage live in [Plugin events](PLUGIN-EVENTS.md).

| Event | Fires when | Key `detail` fields |
|---|---|---|
| `task.created` / `task.deleted` | Session added or removed | — |
| `task.changed` | Watched session field changed | `fields`, `from`, `to` |
| `task.landed` | Session branch merged | `strategy`, `landedOn`, `commit` |
| `task.pr-changed` | PR state or checks changed | `from`, `to` |
| `worktree.created` | Session worktree materialized | — |
| `issue.changed` | Local issue created, edited, deleted | `repo`, `op` |
| `note.filed` | Field note filed (`rove api note`) | `repo`, `author`, `text`, `persisted` |
| `message.delivered` | Text dispatched toward live session | `source`, `tabId`, `length`, `clients` |
| `attention.handled` | Inbox item dismissed or read | `how`, `tabId` |
| `automation.dispatched` / `skipped` / `failed` | Routine run finished | `automationId`, `name`, `status`, `error` |
| `quota.exhausted` / `quota.resumed` | Rate-limit auto-resume armed or fired | `vendor`, `resumeAt` / `delivered` |
| `session.exited` | Hosted PTY crashed abnormally | `tabId`, `pid`, `code`, `signal`, `tail` |
| `plugin.enabled` / `plugin.disabled` | Your plugin toggled in registry | `pluginId` |
| `task.opened` | User selected a session (TUI) | — |
| `file.will-open` / `opened` / `closed` | Files-pane open or close (TUI) | `path`, `via`, `title` |
| `tab.opened` / `tab.closed` | Terminal tab opened or closed (TUI) | `tabId`, `kind`, `title`, `vendor` |
| `agent.running` / `idle` / `turn-complete` / `permission-needed` / `rate-limited` / `error` | Deduped activity state transitions | `tabId` |
| `agent.rate-limit-recovered` | First completed turn after rate limit | `limitedAt`, `limitedForMs` |
| `session.start` / `session.end` | Engine session start/end hooks | — |
| `turn.prompt` / `complete` / `failed` / `interrupted` | Turn lifecycle hooks | `turn`, `failure` |
| `tool.pre` / `tool.post` / `tool.failed` | Engine tool calls (installed only if subscribed) | `tool.name`, `tool.id` |
| `attention.permission` / `attention.question` | Engine blocked on human | `waiting` |
| `context.pre-compact` / `post-compact` | Context compaction | `compact.trigger` |
| `subagent.start` / `subagent.stop` | Nested subagent lifecycle | `subagent.type`, `subagent.id` |

## Calling back into Rove

Prefer execing `"$ROVE_BIN_PATH"` for portability:

```bash
"$ROVE_BIN_PATH" api add --repo <dir> --title T --prompt "…"
"$ROVE_BIN_PATH" api dispatch --task-id ID --prompt "…"
"$ROVE_BIN_PATH" api notify --title "Done"
"$ROVE_BIN_PATH" api prompt --title "URL?"                  # host input dialog
"$ROVE_BIN_PATH" plugin pane open you.example.board --task ID
```

`plugin pane open` prints `{ ok, clients, pane, taskId, title }`; `clients: 0` means no attached UI opened the split.

For push channels, connect to `ROVE_SOCKET_PATH` with newline-delimited JSON (`RoveSocket` in the SDK). Call `hello` to inspect the running daemon's `roveVersion`, supported `capabilities` (channel list), `protocolVersion`, and `homeDir`.
