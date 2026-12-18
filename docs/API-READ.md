# Discover and read

Read-only `rove api` verbs for inspecting schema, engines, sessions, output, diffs, and worktree state.

## discover

- `schema [--verb NAME] [--group GROUP] [--all]` *(offline)*: returns an index by default, one line of at most 100 characters per verb; `--verb` gives a verb's full summary and flags, `--all` every verb's, plus `apiVersion`.
- `engine-list [--status]` *(offline)*: lists launchable engines (built-ins, contrib on `PATH`, custom presets, mod engines) with raw `command`, `protocol`, and suggested `models`. `--status` adds `installed`, `ready`, and `version`. Returns `{ engines }`.
- `repo-match (--origin URL | --root SHA | --path DIR) [--allow-fork]`: resolves a local checkout by origin, root commit, or directory. Returns `{ repo, fork?, folder?, checkouts, searched }`.
- `repo-list`: lists local repos grouped by id (`host/owner/name` or `root:<sha>`). Returns `{ repos: [{ id, primary, checkouts }] }`.

## read

- `list [--repo PATH] [--status S1,S2] [--activity A1,A2] [--archived] [--full] [--fields F1,F2]`: lists sessions across local and reachable machines (8s timeout per machine; misses appear in `unreachableMachines`) plus `activeTaskId`. Filters AND together; comma lists OR. Multi-repo sessions carry `.repoCount`. `--archived` shows only archived sessions; Rows leave out `prompt`, `prStatus` and `sessionPrs` (the reply names them in `omittedFields`); `--full` keeps every key, `--fields` projects the keys you name.
- `page-list [--task-id ID]`: lists published pages (`{ pages }`, each with `slug`, `url`, `title`, `round`, `taskId`).
- `get-task --task-id ID`: returns metadata, `.running`, `.tabs[]` (`id`, `kind`, `title`, `vendor`, `liveVendor`, `lastTitle`, `autoTitle`, `sessionId`, `alive`, `engineAlive`, `liveTitle`, `exit`, `unregistered`), `.task.dispatcher`, `.task.command`, `.task.prompt`, `.task.baseRef`, `.task.prStatus` (`checkState`: `none|pending|passing|failing|unknown`), and `runnability`. **Never treat `alive: null` or `engineAlive: null` as `false`** (`null` means the probe could not look).
- `collect [--task-ids a,b,c] [--group GROUPID] [--repo PATH]`: read-only health snapshot for a round or repo. Returns per-task `.running` (`true`/`false`/`null`; never treat `null` as `false`), `.activity` (`{ state, at, forMs, detail?, source? }`), `.tabs[]` (with `.exit` and `tail` on dead tabs, `layer`: `"pty"|"engine"`), `.changes`, `.base` (`ahead` vs recorded `baseRef` + diffstat), `runnability`, and `repos[]` for multi-repo sessions. Unresolvable task repos return in `unresolvableRepos`.
- `context --repo PATH [--limit N] [--text]`: coordinator orientation read combining tasks by derived `group` (sorted by `rank`), unhandled `attention`, and newest 15 `notes`. `--limit` defaults to `20`; `--text` returns compact `{ text }`.

| `group` | Meaning | Action |
|---|---|---|
| `waiting-on-you` | Permission prompt, unscheduled quota wall, settled error, dead empty tab, failed delete | Answer it |
| `landing` | PR open and approved | Merge it |
| `ready-for-review` | Report filed or turn finished | Review diff |
| `working` | Engine active or quota resume scheduled | Wait |
| `idle` | Checked; at rest | None |
| `unknown` | Could not read state | Inspect (`get-task`, `read-output`) |

- `digest [--repo PATH] [--since-days N]`: summarizes touched tasks, routine runs, and how sessions ended in the window (default 7 days; every repo without `--repo`). `outcomes` holds `merged`, `closed` and `abandoned` counts, `avgMerged` (`{ tau, usd }`, the mean of merged sessions' own cost), `costPerMerged` (everything spent, closed and abandoned sessions included, divided by the merged count), and how many sessions were left out: `unmeasured` (no recorded tokens, out of both figures) and `unpriced` (those plus models without a price, out of `usd`). Averages are `null` when no merged session can be counted.
  - The rows come from `~/.rove/task-outcomes.jsonl`, one per session, kept after the session is deleted (newest 10,000). A session gets its row when its PR merges or closes, when `land` merges it locally, or when it is deleted: unmerged work is then `abandoned`. Directory chats, sessions that share another session's worktree, and `--worktree-only` checkouts no agent used get no `abandoned` row.
- `agent-turns [--task-id ID] [--repo PATH] [--since-days N] [--limit N]`: per-turn telemetry (Claude and Codex) newest first plus `totals` (default 7 days, 200 rows). Each turn carries `usd`, an estimate at list prices that is `null` for a model without one; `totals` adds `usd` (priced turns only, see `unpricedTurns`) and `tau` = uncached input + 0.2 × cache reads + 4 × output, with cache writes counted as uncached input.
- `pty-list` *(offline)*: lists hosted PTY sessions (`sessions: []` = idle host; `sessions: null` = host unreachable, never treat as idle).
- `read-output [--task-id ID] [--tab TAB] [--source auto|history|terminal] [--final] [--cursor C] [--limit N]`: cursor-paged structured history (default 40, max 50) or terminal tail (default 40, max 200) with `fallbackReason`, forward `cursor`, `olderCursor`, and `engineError`. Pair with `watch` and `--cursor` to tail live sessions without attaching. `--final` returns only the last assistant message as `.final` (`{ index, at, text }`, up to 16k characters); read a finished worker this way. A longer string, there or on a page, keeps its start and end around `…[N chars clipped]…`. Each history message carries `index`, which stays the same for that message on every page and increases through the conversation (Claude, Codex, Pi and OMP derive it from the message's place in the transcript, so it is not a count). These engines read only the end of the transcript and the page asked for, so they leave out `totalMessages`. A page stops early once it has read about 4 MB of transcript, so where messages sit far apart (Codex tool output) it can hold fewer than `--limit`; follow `olderCursor` for the rest.
  For Antigravity and Codex, the saved tab session ID takes priority. An unpinned first tab needs a unique first user message matching the task prompt within two minutes of task creation. Without a match, history is unavailable and automatic reads use the terminal.
- `search --query TEXT [--repo PATH] [--limit N]`: case-insensitive search across conversation messages (default 20, max 100; max 3 per session, newest first). Returns `{ query, matches, skipped, truncated }`. Claude, Codex, Pi and OMP transcripts are read from the end, up to 256 MB per session within the 1.5 s budget; `truncated` is true when that or the limit cut the search short.
- `watch (--task-ids a,b,c | --group GROUPID) --until STATE[,STATE] [--timeout MS]`: blocks until a watched task enters any listed engine state (`idle`, `running`, `turn_complete`, `rate_limited`, `permission_needed`, `error`, `dead`) or PR state (`ci_pending`, `ci_passing`, `ci_failing`, `pr_conflicting`, `pr_merged`, `pr_closed`). Emits NDJSON transitions then final JSON (default timeout `300000` ms).
- `inspect [--task-id ID]` *(offline)*: full diagnostic dump (`daemon` activity + `contextUsage`, `sessions`, `sessionExits`, `tabs`). Run first when filing status or crash bugs.
- `ports (--task-id ID | --all)`: lists local TCP listeners owned by task checkouts (`{ taskId, ports }`; `ports: null` means scan failed).
- `viewers [--task-id ID]`: lists UIs currently showing a task (`surface`: `tui|web|phone`, `panel`, `panelOpen`, `narrow`, `local`).
- `worktree-files --task-id ID`: lists tracked and non-ignored untracked worktree-relative paths (`{ files }`).
- `worktree-file --task-id ID --path PATH`: returns base64 preview (`{ path, mime, size, base64 }`) for Markdown, HTML, SVG, PNG/JPEG/GIF/WebP, or PDF up to 5 MB.
- `worktree-diff --task-id ID`: lists changed files (`branch` vs `working`) with line counts (`{ base, files }`).
- `worktree-diff-file --task-id ID --path PATH --scope branch|working|task|turn [--ignore-whitespace] [--base REF] [--turn N]`: returns diff hunks or file preview for one path (`--path .` with `--scope task` diffs everything). `--scope turn` diffs one engine turn from its checkpoints: the work since the newest checkpoint, or that checkpoint against the one before it when nothing changed since; `--turn N` picks an earlier turn. It fails with `NO_CHECKPOINT` before the first checkpoint and carries `turn: { n, live }`.
- `worktree-refs --task-id ID`: lists local branches, remote branches, tags, and recent commits, plus the session's turn checkpoints (`{ branches, remotes, tags, commits, turns }`).
- `review-comments --task-id ID`: lists up to 50 unresolved GitHub PR review threads (`{ taskId, prNumber, threads, totalUnresolved, unavailable? }`).
- `deliveries --task-id ID [--limit N]`: lists newest 50 armed deliveries (`awaiting`, `reported`, `missing`, `skipped`, or routine `quiet`) with `report` or `missing` cause (`turn-complete`, `turn-failed`, `interrupted`, `session-end`, `engine-dead`, `rate-limited`, `transient-failure`, `stalled`).
- `should-run --task-id ID [--tab TAB]`: prints `{ run: true }` (exit `0`) or `{ run: false, reason, detail?, until?, gateIds? }` (exit `3`). Reasons in priority order: `task-missing`, `awaiting-owner`, `report-missing`, `quota`, `engine-error`, `engine-dead`, `awaiting-permission`, `busy`.
