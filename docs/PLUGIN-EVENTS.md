# Plugin event reference

Every event an `[[events]]` hook or `[mod]` can subscribe to, with its trigger, engine support, and `detail` fields. For manifest setup, see [Writing Rove plugins](./PLUGIN-CALLBACKS.md#event-catalog).

All events are **async observers** (exit codes never block or alter host actions). Each fire delivers JSON in `ROVE_PLUGIN_EVENT_JSON` (SDK: `pluginEvent()`), plus `ROVE_PLUGIN_EVENT`, `ROVE_PLUGIN_TASK_ID`, and `ROVE_PLUGIN_TASK_TITLE`:

```jsonc
{
  "event": "tool.post",
  "taskId": "01M0…",
  "task": { "id": "01M0…", "title": "…", "repo": "/path", "branch": "…", "worktreePath": "/path", "vendor": "claude", "status": "in_progress" },
  "vendor": "claude",
  "tabId": "tab-1",
  "sessionId": "…",
  "detail": {},
  "at": 1690000000000
}
```

Optional fields are omitted rather than `null`. Engine support marks: **C** Claude Code · **X** Codex · **K** Kimi Code · **P** Pi · **O** OMP. Product-layer events work with every engine.

## Task lifecycle

Emitted from snapshot diffs after daemon startup (pre-existing sessions never re-fire on boot).

| Event | Fires when | `detail` fields |
|---|---|---|
| `task.created` | Session added to index | — |
| `task.deleted` | Session removed from index (`task` has last state) | — |
| `task.changed` | Watched session field changed | `fields: string[]`, `from`, `to` |
| `task.landed` | Session branch merged into base repo | `strategy` (`merge`\|`squash`), `landedOn`, `commit` |
| `task.pr-changed` | PR lifecycle, checks, or review changed | `from?`, `to?` (`TaskPRStatus`) |
| `worktree.created` | Worktree materialized (ensure or adopt, once per session) | — |

`task.changed` watches `title`, `branch`, `worktreePath`, `status`, `pinned`, `vendor`, `command`, `modelEffort`, `linkedWorkItem`, and `noProject` (ignoring `position`, `updatedAt`, `createdAt`, `quotaResume`, `deletion`, and `prStatus`). Adopting a session with an existing worktree emits `task.created` then `worktree.created`.

## Issues, notes, delivery, attention

| Event | Fires when | `detail` fields |
|---|---|---|
| `issue.changed` | Local issue mutated (`create`, `setStatus`, `update`, `link`, `unlink`, `delete`) | `repo`, `op` |
| `note.filed` | Session filed a field note (`rove api note`) | `repo`, `author`, `text` (512-char cap), `length`, `persisted` |
| `message.delivered` | Text broadcast to live session (reach, not receipt) | `source` (`dispatcher`\|`note`), `tabId?`, `length`, `clients` |
| `attention.handled` | Human resolved an Inbox alert | `how` (`dismissed`\|`read`), `tabId?` |

Read uncapped note text via `rove api note-list`. On `message.delivered`, `clients: 0` means no attached UI received the broadcast.

## Automations and quota

| Event | Fires when | `detail` fields |
|---|---|---|
| `automation.dispatched` | Routine run `dispatched` or `revived` | `automationId`, `name`, `repo?`, `status`, `trigger` (`scheduled`\|`manual`), `scheduledFor`, `tabId?` |
| `automation.skipped` | Routine run skipped (`skipped_precheck`, `skipped_missed`, `skipped_cancelled`, `skipped_unavailable`) | Same as above + `error?` |
| `automation.failed` | Routine run `dispatch_failed` | Same as above + `error?` |
| `quota.exhausted` | Rate limit armed auto-resume schedule | `vendor`, `resumeAt` (ISO) |
| `quota.resumed` | Auto-resume sent continue prompt | `delivered: boolean` |

Routine events are at-most-once across crashes; `taskId` may identify a target whose launch failed.

## Sessions and crashes

| Event | Engines | Fires when | `detail` fields |
|---|---|---|---|
| `session.start` | C, X, K, P, O | Engine session started | — |
| `session.end` | C, K, P, O | Engine session ended cleanly | — |
| `session.exited` | All | Hosted PTY died abnormally (non-zero or signal) | `key`, `tabId?`, `pid`, `code`, `signal`, `exitedAt`, `tail: string[]` |

`session.end` never fires on a crash; subscribe to `session.exited` for crash handling (`tail` holds ANSI-stripped output lines).

## Turns and activity

`agent.*` events are deduped per session+tab badge transitions; `turn.*` events fire once per engine hook report.

| Event | Engines | Fires when | `detail` fields |
|---|---|---|---|
| `agent.running` | All | Session+tab entered working state | — |
| `agent.idle` | All | Session+tab entered idle state | — |
| `agent.turn-complete` | All | Session+tab finished a turn | — |
| `agent.permission-needed` | All | Session+tab blocked on human input | — |
| `agent.rate-limited` | All | Session+tab hit rate limit | — |
| `agent.error` | All | Session+tab entered error state | — |
| `agent.rate-limit-recovered` | All | First completed turn after rate limit | `limitedAt` (ISO), `limitedForMs` |
| `turn.prompt` | C, X, K, P, O | User prompt submitted to engine | — |
| `turn.complete` | C, X, K, P, O | Engine finished turn | `turn?` (`id`, `model?`, `usage?`, `startedAt`, `endedAt`) |
| `turn.failed` | C, K, P, O | Turn failed (after final retries) | `failure` (`rate_limit`\|`billing`\|`transient`\|`other`), `note?` |
| `turn.interrupted` | K, P, O native; C, X TUI-emulated | User interrupted turn | — |

On Claude and Codex, `turn.interrupted` is emulated by the attached TUI and never fires headlessly; subscribe to `agent.idle` too for headless workflows.

## Tools, attention, compaction, subagents

| Event | Engines | Fires when | `detail` fields |
|---|---|---|---|
| `tool.pre` | C, X, K, P, O | Before engine tool call | `tool.name?`, `tool.id?` |
| `tool.post` | C, X, K, P, O | After engine tool call | `tool.name?`, `tool.id?` |
| `tool.failed` | C, K, P, O | Engine tool call failed | `tool.name?`, `tool.id?` |
| `attention.permission` | C, K, O | Engine blocked on approval dialog | `waiting: "permission"` |
| `attention.question` | C, O | Engine blocked on user question | `waiting: "input"` |
| `context.pre-compact` | C, X, K, P, O | Before context compaction | `compact.trigger` (`manual`\|`auto`) |
| `context.post-compact` | C, X, K, P, O | After context compaction | `compact.trigger` (`manual`\|`auto`) |
| `subagent.start` | C, K | Nested subagent started | `subagent.type?`, `subagent.id?` |
| `subagent.stop` | C, K | Nested subagent stopped | `subagent.type?`, `subagent.id?` |

**Volume gate:** `tool.*` hooks are installed into engine config only while an enabled plugin subscribes to them (changes apply on next Rove start). Keep `tool.*` hooks sub-second.

## UI moments and plugin registry

UI moments fire only while a TUI is attached.

| Event | Fires when | `detail` fields |
|---|---|---|
| `task.opened` | User selected a session row | — |
| `project.opened` | Reserved in contract (never fires) | — |
| `file.will-open` | Before Files-pane opens a file (non-blocking) | `path` |
| `file.opened` | After Files-pane opens a file | `path`, `via` (`plugin`\|`editor`\|`external`) |
| `file.closed` | Editor tab closed | `path`, `title?` |
| `tab.opened` | Terminal tab opened (ignores mount restores) | `tabId`, `kind`, `title?`, `vendor?`, `purpose?` |
| `tab.closed` | Terminal tab closed | `tabId`, `kind`, `title?`, `vendor?`, `purpose?` |
| `plugin.enabled` | Your plugin enabled (delivered to you only) | `pluginId` |
| `plugin.disabled` | Your plugin disabled (last event delivered) | `pluginId` |

## Threshold policies

Threshold checks (such as dirty-file count or quota percentage) are not events. Subscribe to `worktree.changes` or `usage.snapshot` over `RoveSocket` ([Plugin SDK](PLUGIN-SDK.md)) and evaluate thresholds in your plugin.

## See also

- [Writing Rove plugins](PLUGIN-AUTHORING.md)
- [Plugin SDK](PLUGIN-SDK.md)
