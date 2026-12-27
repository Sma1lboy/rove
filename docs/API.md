# rove api

`rove api` is Rove's JSON-first CLI for scripts and agents. Each call connects to (or starts) the daemon, prints one JSON object to stdout, and exits. Verbs marked *offline* skip the daemon.

![A rove api call parses flags in the CLI, invokes rove-daemon over daemon.sock, and returns JSON on stdout with exit 0 or an error object on stderr](assets/reference/api-call-flow.svg)

Run `rove api schema` (or `rove api schema --verb <name>`) for the live machine-readable spec, and `rove skill install` to teach an agent this surface. External clients without shell access can use the opt-in [MCP server](./MCP.md) (`rove mcp`), which exposes the same registry. For non-API commands, see [CLI reference](./CLI.md).

## One contract, three transports

Every verb shares one contract (names, flags, results, error codes) across three transports:

| Transport | Call | Answer |
|---|---|---|
| CLI | `rove api <verb> --flag value` | Result JSON on stdout (`--envelope` wraps it) |
| Daemon socket | `api.invoke` `{ "verb", "params" }` | `{ apiVersion, ok, result\|error }` |
| Bridge WebSocket | `api.invoke` `{ "verb", "params" }` | `result` or `error` object |

`params` use flag names (`"task-id"`, not `taskId`) typed per `schema --verb`. A daemon-socket call may add `"once": "<key>"`: a second call with the same key within 10 minutes gets the first call's answer instead of running again (a refusal is not remembered), so a client that lost the answer can safely resend. It may also add `"progress": true`: `worktree-search` then sends `api.progress` events on that connection while it runs, each holding the `files` found since the last one, at most about every 80 ms and only as fast as the caller reads. Its answer has the totals and an empty `files`. Other verbs, a request with `once`, an older Rove, and a machine that limits callers to the worktree send no events and answer in full. Closing the connection ends the search. Over socket or bridge: paths must be absolute, stdin (`--prompt-file -`) is unavailable, and streaming verbs (`watch`, `pane-graphics`) return `CLI_ONLY_VERB`.

## Run a verb on another machine

Pass `--machine <alias>` (or `"machine"` over socket/bridge) to run a verb on a registered machine ([Machines](MACHINES.md)).

- `--machine local` targets this machine; `--machine auto` picks the lowest-load eligible machine (prefers one holding `--repo` unless `--clone` is set).
- Calling a verb with a remote `--task-id` routes to that machine automatically; a machine that does not list its sessions within 8s is not searched.
- A machine that failed to answer is skipped, not waited for, by `list`, `--machine auto` and that `--task-id` search. `list` still names it in `unreachableMachines`. It is asked again as soon as the daemon reaches it, or by a background recheck about once a minute while commands run. `--machine <alias>` always tries it.
- `add --machine <alias>` keeps the agent local and places only its workspace there (`--workspace-on`), unless `--engine-there` is set.
- Paths on the remote side must be absolute there; a file named by `--prompt-file`, `--text-file`, `web --steps-file`, `report --json` or an op in `batch` is read here and its text is sent; `page-publish --file` and `bot-create --soul-file` / `--from` name a file on that machine; `--repo` matches by repo id (`--allow-fork` accepts forks, `--clone` clones missing repos).

## Socket limits and recovery

Daemon and PTY-host frames are newline-delimited JSON capped at **8 MiB UTF-8 per frame** and **8 MiB per-reader outbound queue**. Oversized frames close the connection without a parse-error reply. Outstanding RPCs reject on disconnect without automatic retry; PTY disconnection leaves hosted sessions running.

## The orchestration loop

```bash
# 1. Fan out isolated attempts
rove api add --repo "$PWD" --agents claude:2,codex:2,copilot:1 \
  --prompt "Try independent approaches to simplify the auth flow."

# 2. Observe without attaching
rove api read-output --task-id <id> --final
rove api read-output --task-id <id> --tab tab-3

# 3. Compare and land the winner
rove api collect --group <groupId>
rove api land --task-id <id>
```

Workers spawned from a Rove session record the calling tab as `dispatcher`: a bare `rove api send --prompt "..."` replies to it, or `report` pastes a `[ROVE REPORT]` line there.

## In this section

- [Output and error codes](API-CONTRACT.md)
- [Discover and read](API-READ.md)
- [Create and edit](API-CREATE.md)
- [Drive sessions](API-DRIVE.md)
- [Lifecycle and worktrees](API-LIFECYCLE.md)
- [Issues, routines, GitHub, spaces and bots](API-TRACKING.md)
- [Verification and outcomes](VERIFY.md)
