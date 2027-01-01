# Output and error codes

How `rove api` formats JSON responses, sets exit codes, and reports structured errors across CLI, socket, and bridge calls.

- **Success:** single JSON object on stdout, exit `0` (`--pretty` indents, `--envelope` wraps).
- **Error:** `{ "error": { "message", "code", "hint"?, "nextCommandArgs"? } }` on stderr. Match on `code`, never `message`.
- **Exit codes:** `0` success · `1` runtime/RPC error · `2` usage or flag error · `3` partial parallel round (`PARTIAL_FANOUT`), a command on several sessions or a `batch` with at least one failed item (`failures` above 0, also when all failed), a `delete --wait` whose removal failed (`status: "failed"`), or `should-run` / `send --if-runnable` skip (payload still on stdout).
- `rove api <verb> --help` prints verb usage and exits `0`.
- Flag syntax: `--key value` or `--key=value`, bare booleans (`--force`) or explicit (`--pinned=false`). `spawn-task` aliases `add`.
- Engines are chosen by `--command` (engine id from `engine-list` or a raw command line; see [Engines](./ENGINES-CUSTOM.md#engine-presets-and-protocols)).
- Removed verbs (`fan-out`, `set-*`, `rename`, `pin`, `issue-set-status`, `routine-set-enabled`) return `UNKNOWN_VERB` with their replacement in `nextCommandArgs`.

## Codes the CLI itself raises

| Code | Raised when |
|---|---|
| `MISSING_VERB` | `rove api` called with no verb |
| `BAD_VERB` | Unknown verb or `schema` target |
| `UNKNOWN_VERB` | Removed verb (`nextCommandArgs` gives replacement) |
| `MISSING_FLAG` | Required flag omitted, or `--task-id`, `--task-ids`, `--group` or `--tab` given empty (an unset shell variable) |
| `BAD_FLAG` | Unknown, invalid, or unparseable flag |
| `BAD_TAB` | Invalid `--tab` (or `send --tab new`) |
| `BAD_DAEMON` | Daemon unreachable or failed to start. A daemon that accepts connections but does not answer gets about 20 seconds first; the verb itself has not been sent, so it is safe to run again |
| `DAEMON_VERSION_SKEW` | Daemon build lacks this verb |
| `DAEMON_UNREACHABLE` | Daemon socket refused connection (safe to retry) |
| `CLI_ONLY_VERB` | Verb that only runs as a `rove api` command (`watch`, `pane-graphics`, `workflow-*`) called over a socket, bridge or `batch` |
| `UNKNOWN_MACHINE` | `--machine` names no registered machine |
| `MACHINE_UNREACHABLE` | Remote machine unreachable over SSH or the relay. Also returned for a `--task-id` that no computer that answered holds, while another did not answer: the session may be there, so connect it and retry |
| `MACHINE_NO_ANSWER` | The link dropped, or that Rove stopped responding, after the request was sent, so it may or may not have happened; check before retrying |
| `MACHINE_UNSUPPORTED` | The web client asked for something that only works on a session on this computer, not on another machine or an `ssh://` workspace |
| `MACHINE_RELAY_NO_SSH` | Needs SSH, and the machine is paired through the relay |
| `MACHINE_INBOUND_DENIED` | A relay-paired machine's inbound policy refused the request |
| `NO_REMOTE_CHECKOUT` | Remote machine has no checkout (pass `--clone`) |
| `FORK_MATCH` | Remote checkout is a fork (pass `--allow-fork`) |
| `NO_LOCAL_CHECKOUT` | Local repo id missing (pass `--clone` or path) |
| `CLONE_FAILED` | `add --clone` failed during `git clone` |
| `UNPUSHED_BASE` | `--base-branch` commits missing on remote |
| `INBOUND_DENIED` | Remote machine inbound policy refused verb |
| `MCP_FORBIDDEN` | Verb disallowed by the active `rove mcp` permission mode or excluded from MCP |
| `PUSH_FAILED` | Branch push failed during `publish` or `land` |
| `MACHINE_VERSION_SKEW` | Remote Rove is too old for the request |
| `SESSION_MOVE_FORWARDED` | `session-move` run through another machine instead of the one that registered both ends |
| `MISSING_TARGET` | No `--task-id`, calling session, or active session. Also `send` without `--task-id` from a process with `$ROVE_TASK_ID` that Rove cannot confirm runs in that session; the hint names the session that started it |
| `NO_REPLY_ADDRESS` | Bare `send` with no recorded `dispatcher` |
| `BAD_REF` | `verify` got an empty or unknown `--base`, or found no base ref to diff against |
| `REMOTE_WORKTREE_UNSUPPORTED` | Review needs a direct managed workspace link to a single repository. Also `verify`, `publish`, `integrate`, `sync`, and `delete --delete-remote` on a session whose worktree is on another machine (run `verify` with `--machine`) or in an `ssh://` workspace: the message names the computer to do it on, and nothing was done here |
| `MIXED_MACHINES` | Explicit integration targets must live on one machine |
| `REMOTE_CHECK_REQUIRES_MACHINE` | Use explicit machine selection and remote session IDs to run a remote integration check |
| `VERIFIER_UNAVAILABLE` | `verify` found no verifier engine to run |
| `VERIFIER_FAILED` | The `verify` engine run failed or returned no usable verdict |
| `VERIFY_BLOCKED` | The reviewer blocked the merge. Check the findings and repair status in `verification` |
| `VERIFY_STALE` | The branch or destination changed during review. Run `land --verify` again |
| `VERIFY_UNSUPPORTED` | `land --verify` requires a single local worktree without a repo selector; for a worktree on another machine, `nextCommandArgs` reviews it there. For a session of an `ssh://` workspace the message names the computer |
| `VERIFY_WORKTREE_MISMATCH` | Check out the session branch at its current tip and commit all changes before review |
| `NOT_RATE_LIMITED` | `resume-quota` on non-rate-limited session |
| `NOT_INTERRUPTED` | `interrupted-resume` or `interrupted-dismiss` on a session with no interrupted turn |
| `MISSING_TEXT` | `row-token` without `--text` or `--clear` |
| `TASK_NOT_FOUND` | Named session ID not found on this computer or any registered machine, all of which answered |
| `TASK_ARCHIVED` | The session is archived. Unarchive it before sending a prompt or reopening a tab. A saved gate answer stays in the Inbox until delivery. |
| `TAB_NOT_FOUND` | Named `--tab` missing or dead |
| `TAB_COLLISION` | Newly allocated tab id already running |
| `FILE_NOT_FOUND` | `tab-new --kind editor --file` missing |
| `NO_EDITOR` | No configured or installed TTY editor found |
| `OUTSIDE_WORKTREE` | `panel-show --view browser --path` leads out of the task's worktree, or into `.git`, for a caller limited to the worktree, such as a restricted MCP client |
| `PANE_NOT_FOUND` | Mod pane not found on enabled mods |
| `TAB_NOT_SPLITTABLE` | `tab-split` on a non-terminal tab |
| `LAST_LEAF` | `tab-split --action close` on sole pane |
| `RESET_ENGINE` | `tab-split --action reset` on engine pane |
| `TAB_NOT_REVIVABLE` | `tab-revive` on preview or viewport tab |
| `RUN_NOT_FOUND` | `routine-respond --run` id unknown or pruned |
| `RESPONSE_TOO_LARGE` | Summary or response exceeds 32,000 characters |
| `DELIVERY_NOT_FOUND` | Delivery id unknown or pruned |
| `GATE_NOT_FOUND` | Named gate id not found |
| `GATE_NOT_OPEN` | Gate already answered or withdrawn |
| `GATE_NOT_REPLACEABLE` | `gate-raise --replaces` named another session's or tab's gate, or one holding a message; nothing changed |
| `BAD_SCRIPT` | `workflow-run` or `workflow-resume` got a script that does not parse |
| `WORKFLOW_NOT_FOUND` | No workflow run with that `--run` id |
| `WORKFLOW_NOT_RESUMABLE` | `workflow-resume` on a run that is still going or done |
| `WORKFLOW_NOT_RUNNING` | `workflow-stop --step` on a run that is not running |
| `WORKFLOW_STEP_NOT_ACTIVE` | `workflow-stop --step` names no unfinished step |
| `WORKFLOW_STARTING` | The daemon is still loading saved runs; retry in a moment |
| `WORKFLOW_LOCAL_ONLY` | Another computer asked for a workflow request |
| `BAD_OPTION` | `gate-answer --option` not in gate options, or `--text` on a page-note or guest-question decision; `question-answer`: the card has no such option, or does not take this answer |
| `NO_QUESTION` | `question-answer`: no question card is open, or no engine runs there |
| `NOT_A_QUESTION` | `question-answer`: the engine asks for a permission, trust, a sign-in or something else Rove does not take for a question card; only the user answers it |
| `PAGES_NOT_CONFIGURED` | `page-publish` with no `pages.server` set |
| `PAGES_UNAUTHORIZED` | Page server refused `pages.token` |
| `PAGES_SERVER` | Page server answered with an error status |
| `PAGE_EMPTY` / `PAGE_TOO_LARGE` | `page-publish --file` is empty or over 4 MB |
| `PAGE_IS_DOC` | `page-publish --file` names a project document the owner shares; edit the document, the owner publishes it |
| `NO_ENGINE_TAB` | Session has live tabs, none is an engine |
| `NOT_A_REPO` | `--repo` invalid or non-repo with git-only flag |
| `NOT_A_GIT_REPO` | Target path or extra repo is not a git repo |
| `REPO_DUPLICATE` | Same repo root listed twice in `add` |
| `TOO_MANY_REPOS` | More than 8 repos passed to `add` |
| `REMOTE_EXTRA_UNSUPPORTED` | Multi-repo `add` includes a remote workspace |
| `INVALID_BRANCH` | `--branch` failed `git check-ref-format` |
| `REPO_UNRESOLVABLE` | Repository path gone or unreadable |
| `NO_WORKTREE` | Session has no materialized worktree |
| `NOT_FOUND` | `panel-show --view browser --path`: not an HTML file, nor a folder with an `index.html`. `worktree-files` / `worktree-search`: `--dir` is not a folder. `worktree-write`: the folder of `--path` does not exist |
| `NOT_READABLE` | A `worktree-*` verb: `--path` or `--dir` cannot be opened, or the computer it is on did not answer |
| `NOT_ALLOWED` | Rove may not read `--dir` (`worktree-files`, `worktree-search`), or read or write `--path` (`worktree-text`, `worktree-write`) |
| `EDIT_UNSUPPORTED` | `worktree-text` / `worktree-write` on a session of an `ssh://` workspace |
| `TOO_LARGE` | `worktree-write`: the text is over 50 MB |
| `FILE_NOT_TEXT` | `worktree-write`: the file on disk is binary, over 50 MB, or not text in `--encoding` (UTF-8 without it), so text does not replace it |
| `NOT_IN_ENCODING` | `worktree-write`: `--encoding` has no such character; the message lists them and nothing was written |
| `STAGED_GONE` | `worktree-write --staged`: the parts are gone, or one is missing or came twice; send the whole text again |
| `BAD_PATTERN` | `worktree-search`: `--query` is not a valid regex |
| `SEARCH_FAILED` | `worktree-search`: `git grep` failed; the message is its own |
| `TASK_BUSY` | `fork-from --through`: the turn that message started is still running; fork once it ends. `tab-engine --when idle`: a turn is running |
| `ENGINE_DRAFT` | `tab-engine`: the engine's own message box holds text that was not sent, so it was not restarted (`--when idle` or `now`; `after-turn` waits instead) |
| `COMMANDS_RUNNING` | `tab-engine`: commands the session started are still running, so it was not restarted (`--when idle`; `after-turn` waits instead); `--when now` ends them |
| `CANNOT_RESUME` | `tab-engine`: Rove cannot reopen this conversation in the engine, so it was not restarted |
| `RESTART_FAILED` | `tab-engine`: the engine did not come back with the new model or effort; the old ones were put back, and the message says whether the session runs again |
| `MESSAGE_NOT_FOUND` | `rewind --message`, `fork-from --message`: no such message in the tab's current conversation, or it was sent into a running turn |
| `REWIND_NOT_FOUND` | `rewind --undo`: not the tab's latest rewind, or its latest one still in effect |
| `NOTHING_CHANGED` | `rewind --message`: no file to take back and no conversation to shorten |
| `PLAN_CHANGED` | `rewind --expect`: a person edited files since the preview; nothing was changed, preview again |
| `CHECKPOINT_UNREACHABLE` | The connection to the computer that holds the files was lost while saving, listing or going back to a checkpoint. Nothing is guessed; ask again once it is back, and a half-done `rewind` is finished or put back first |
| `ENGINE_STILL_RUNNING` | `rewind`, `tab-engine`: the session did not stop, so nothing was changed |
| `REWIND_FAILED` | `rewind`: a step failed; the message says whether everything was put back. `queued` lists waiting prompts still set aside (`aside` in `queue-list`) |
| `ENGINE_UNSUPPORTED` / `EARLIER_ENGINE` | `rewind --only conversation`: the engine's conversations cannot be shortened, or the message was sent to a bot's earlier engine. `fork-from`: the same, in a session that also has no snapshots of its files |
| `BASE_CHECKOUT` | Target is the repo's primary checkout |
| `CALLER_WORKTREE` | `delete` / `remove-worktree` run inside target |
| `HISTORY_REQUIRED` | `--source history` on engine without history reader |
| `HISTORY_UNREADABLE` | Engine history file could not be parsed |
| `CURSOR_INVALID` | Malformed `--cursor` token |
| `CURSOR_TASK_MISMATCH` | Cursor belongs to a different session |
| `SOURCE_CHANGED` | Cursor source, session, or tab changed |
| `TAB_RESTORED` | Frozen tab requires `--respawn` (idle-evicted tabs revive without it) |
| `NO_CONVERSATION` | Source tab holds no conversation yet |
| `TAB_ALIVE` | `send --replace` on a still-running engine |
| `NO_TRANSCRIPT` | Source engine keeps no readable transcript |
| `ENGINE_NOT_RUNNING` | Tab dropped to shell (no live engine), also when the engine exits while the message waits or is being typed; Enter is not pressed then. `send` to a session whose launch command is still running waits up to 20 s for its engine first, and answers this when none appears or the engine fails to start. `interrupt` answers this too, and presses no key. Carries `failure` like `SESSION_FAILED` |
| `AWAITING_PERMISSION` | Target tab is showing a permission, question, login, trust or update menu, is in Claude's `!` shell mode, or its engine has just started and is not ready for a message yet. Nothing was typed |
| `ENGINE_PROBE_FAILED` | Process probe failed or timed out, or it cannot tell and the engine's input box is not on screen |
| `DISPATCHER_UNREACHABLE` | Dispatcher tab and session have no live engine |
| `QUESTION_CHANGED` | `send --ask` or `question-answer --id` named a question that is not the open one, or somebody is answering it; nothing was sent |
| `UNCONFIRMED` | The message may or may not have arrived: the session never confirmed it, or Rove restarted meanwhile |
| `TYPED_NOT_SENT` | The message is in the session's input box but Enter failed. Press Enter there; sending again types it twice |
| `NOT_DELIVERED` | Session created but prompt never reached engine |
| `EMPTY_SUCCESS_REPORT` | Success report with 0 commits (pass `--allow-empty`) |
| `SESSION_FAILED` | Engine session failed to start or write; `failure` says why when the engine exited: `{ cause, engine, output?, fix? }`, `cause` one of `notInstalled`, `signIn`, `outdated`, `usageLimit`, `badCommand`, `stopped`, `unknown` |
| `ENGINE_LIMIT` | Launch would exceed `engine.maxLiveSessions` |
| `ENGINE_ADMISSION_UNAVAILABLE` | PTY host predates atomic session admission |
| `ENGINE_ADMISSION_BUSY` | Admission race; retry returned command |
| `BAD_EFFORT` | Effort level unsupported by engine, or by that engine's bots (`bot-create`) |
| `BAD_MODEL` | Engine declares no model flag. Also `add`, `routine-create`, `routine-update` and `bot-create` when no engine was named and `--model` belongs to another engine than the default: nothing is created, and `nextCommandArgs` repeats the call with the matching engine |
| `PROFILE_NOT_FOUND` | `--profile` names no entry under `engineProfiles` in `state.json` |
| `PROFILE_VENDOR_MISMATCH` | `--profile` belongs to a different engine than the resolved one |
| `CONFLICTING_FLAGS` | Mutually exclusive flags passed together |
| `EMPTY_SESSION` | `add` without prompt, `--start`, or `--worktree-only` |
| `REPO_HAS_NO_COMMITS` | Worktree/fork requested on unborn repo |
| `SAME_PROJECT` | `update --project` names current workspace |
| `CHILD_NOT_MOVABLE` | `update --project` on a child session |
| `REMOTE_MOVE_UNSUPPORTED` | `update --project` across remote machine |
| `HOME_NOT_A_PROJECT` | Home directory passed as `--repo` or `--project` |
| `NOT_A_LINKED_REPO` | `--isolate-in` is not a top-level git symlink |
| `REMOTE_PARENT_UNSUPPORTED` | Nesting across remote workspaces |
| `PARENT_NOT_FOUND` | `--parent` id not found on this machine |
| `PARENT_IS_SELF` | `--parent` names the session itself |
| `PARENT_CYCLE` | `--parent` names a descendant session |
| `PARENT_ARCHIVED` | `--parent` is archived (or its top-level ancestor is); unarchive it first |
| `PARENT_IN_GROUP` | `update --group` parent is inside that group |
| `TASK_NOT_MOVABLE` | Cannot reparent or move a routine session, or `session-move` on a session that does not own a local managed worktree, such as one of an `ssh://` workspace |
| `PARTIAL_FANOUT` | Parallel round had at least one failure (exit 3) |
| `SKIPPED` | `should-run` or `send --if-runnable` skipped (exit 3) |
| `UNSUPPORTED` | `interrupt` on engine without interrupt sequence; `tab-engine` on a bot |
| `WATCH_TIMEOUT` | `watch` hit `--timeout` before matching |
| `DAEMON_GONE` | Daemon exited mid-`watch` |
| `GITHUB_SIGNED_OUT` | `gh` has no github.com login on target |
| `GITHUB_GH_MISSING` | `gh` CLI not installed on target |
| `GITHUB_LOGIN_FAILED` | GitHub device flow or token login failed |
| `GITHUB_LOGIN_CANCELLED` | Pending `github-login` cancelled |
| `GITHUB_LOGOUT_FAILED` | `gh auth logout` failed |
| `GITHUB_SYNC_FORWARDED` | `github-sync` refused from remote hub |
| `GITHUB_APPLY_FORWARDED_ONLY` | `github-apply` called directly |
| `MACHINE_UPDATE_FAILED` | Remote `rove update` or restart failed |
| `MACHINE_UPDATE_FORWARDED` | `machine-update` refused from remote hub |
| `DESKTOP_UNAVAILABLE` | `rove-desktop` browser IPC socket unavailable; only `web nav <url>` works without it |
| `BROWSER_ERROR` | Desktop browser IPC or CDP command failed |
| `BROWSER_TIMEOUT` | Desktop browser command exceeded `--timeout` |
| `TERMINAL_NOT_FOUND` | `theme-import` found no readable terminal config |
| `THEME_EXISTS` | User theme already exists (pass `--force`) |
| `BAD_THEME` | Theme name or schema invalid |
| `BOT_RENAME_REFUSED` | `update --title` run by a bot on its own session (a bot's title is its name; when the owner asked for a new one, use `bot-rename --name`), or `bot-rename --id` from a bot's session naming another bot. Nothing is written |
| `BAD_DESCRIPTION` | `bot-describe --text`: empty, or more than 60 characters. Nothing is written |
| `BOT_DESCRIBE_REFUSED` | `bot-describe` from a bot's own session: it named another bot, or cleared its line without `--owner` |
| `BOT_CHAT_REFUSED` | `bot-chat --id` from a bot's own session naming another bot. Nothing is opened |
| `BAD_BOT` | `bot-create`: empty name, bad or taken id, a `--soul-file` that cannot be read or is over 8000 characters, or an engine that cannot run without its terminal screen. `bot-look`: unknown id, or the Rove bot. Any `--look` (also on `gate-raise`): not JSON, or a part that does not exist; the message lists the ones that do |
| `BOT_NEEDS_OWNER_OK` | `bot-create` from a bot's own session: no `--gate`, or the gate is not one that bot raised and the owner answered `create` in the app, or it already made a bot |
| `BAD_BOT_PACKAGE` | `bot-create --from` / `bot install`: the package is not https or a local path, is too large, or is not valid bot JSON |
| `BOT_REQUIREMENTS_MISSING` | `bot-create --from` / `bot install`: the package's `requires` names a connector, mod or CLI this machine lacks; the message lists each with its fix, and nothing was created |
| `ENGINE_NOT_INSTALLED` | `bot-create`: the bot's engine is not installed on this machine |
| `NOT_IN_GROUP` | `group-*`: not run from a bot's group session, or the bot is no longer a member of that group |
| `GROUP_GONE` | `group-*` / `memory*` from a group session: the group was dissolved or deleted |
| `NOT_A_BOT` | `memory*`: not run from a bot's own session |
| `SPACE_EXISTS` | `space-create`: a folder or mod of that name is already there; nothing was written |
| `SPACE_FORBIDDEN` | `space-*`: the call came from another machine, or may not do this. `space-set`: a key under `ext/`, written from your own terminal; use another key |
| `SPACE_NOT_FOUND` | `space-*`: there is no space of that name; `space-list` has the names |
| `SPACE_CONFLICT` | `space-set --if-rev`: the row changed since; `rows` holds it as it is now, and nothing was written |
| `SPACE_BAD_WRITE` | `space-set`: a key with characters it may not have, or a value over 32 KB |
| `SPACE_FULL` | `space-set`: the space's data would go over 5 MB; nothing was written |
| `SPACE_NO_VERSION` | `space-restore`: no such version, or `--data` for one whose data history is gone (put back the page alone) |
| `SPACE_NO_WEB` | `space-share`, `space-unshare`: the web page is not running; run `rove --web` first |
| `BOARD_FULL` | `group-board-add`: the group board already holds its maximum number of items |
| `BAD_MEMORY` | `memory*`: bad topic name, text over the size limit, a memory path that is a symlink, a new memory whose topic exists, or a `memory-edit --old` that no line or several lines have (nothing changes; several are listed) |
| `MEMORY_CHANGED` | `memory-save`: the file changed since `--expect`; nothing was overwritten, your text is kept under `memory/conflicts/`, read again and merge |

`DELIVER_FAILED` and `CREATE_FAILED` appear inside `PARTIAL_FANOUT` payloads under `failures[].error.code`.
