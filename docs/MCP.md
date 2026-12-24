# MCP server (`rove mcp`)

`rove mcp` exposes Rove's [`rove api`](./API.md) contract as an opt-in Model Context Protocol (MCP) server for external clients without shell access, such as Claude Desktop, Cursor, or Codex.

![Three distinct surfaces: in-session coding agents run rove api and rove skill over shell, external MCP clients opt into rove mcp over stdio or loopback HTTP, and rove machine mcp forwards remote MCP servers over SSH into local sessions](assets/reference/mcp-surfaces.svg)

**Disabled by default.** Installing or running Rove opens no MCP port and starts no listener until you opt in. For coding agents already inside a Rove terminal session (`$ROVE_TASK_ID` set), use `rove api` and `rove skill install` directly instead of MCP.

> `rove mcp` exposes **Rove itself** as an MCP server. To forward a remote machine's MCP servers into local sessions, see [`rove machine mcp`](./MACHINES-WORKSPACE.md#forward-remote-mcp-servers).

## Quick setup (stdio)

Stdio runs on demand as a subprocess with no open port and no token. Generate a ready-to-paste snippet for your client:

```bash
rove mcp config --client claude-desktop
rove mcp config --client cursor
rove mcp config --client codex
rove mcp config --client claude-code
```

Or run stdio directly:

```bash
rove mcp                              # full mode (default)
rove mcp serve --mode standard        # blocks destructive verbs
rove mcp serve --mode readonly        # read-only (alias: --readonly)
```

## Loopback HTTP (opt-in)

For clients that connect over HTTP (`POST http://127.0.0.1:7879/mcp`):

```bash
rove mcp enable                                        # 127.0.0.1:7879, full mode
rove mcp enable --port 7879 --mode readonly            # custom port and mode
rove mcp status                                        # running state, bind, mode
rove mcp token                                         # print Bearer token
rove mcp token --rotate                                # rotate token immediately
rove mcp config --client claude-desktop --transport http --show-token
rove mcp disable                                       # stop and persist disabled
```

HTTP config snippets omit the raw token unless you pass `--show-token`. You can also toggle HTTP MCP, change its mode, rotate the token, and copy snippets in **Connectors → Local MCP server** in the web client.

## Tools

Tools are generated from the live `rove api` schema (inspect with `rove mcp tools [--mode readonly|standard|full] [--json]`):

- **21 direct tools (`rove_*`):** `rove_list`, `rove_get_task`, `rove_context`, `rove_read_output`, `rove_collect`, `rove_search`, `rove_worktree_diff`, `rove_worktree_diff_file`, `rove_worktree_files`, `rove_repo_list`, `rove_engine_list`, `rove_gates`, `rove_add`, `rove_send`, `rove_update`, `rove_interrupt`, `rove_gate_answer`, `rove_panel_show`, `rove_todo`, `rove_land`, `rove_delete`.
- **`rove_schema`:** inspect allowed verbs and exact flags for the active mode.
- **`rove_invoke`:** call any other allowed `rove api` verb using canonical flag names (such as `"task-id"`), including `web` for Rove Desktop's native browser.

## Permission modes and security

| Mode | Allowed verbs | Blocked verbs |
| --- | --- | --- |
| `full` (default) | All MCP-eligible verbs, including destructive and `web` `eval`/`fetch` | Excluded verbs only |
| `standard` | Read plus session creation, messaging, edits, `panel-show`, and safe `web` actions (`tab`, `nav`, `snap`, `screenshot`, `handoff`, non-`eval` `batch`) | Destructive verbs, `web` `eval`/`fetch`/`batch` with `eval`, and excluded verbs |
| `readonly` | Discovery and read verbs only | All writes and excluded verbs, `integrate` with `--check`, which runs a command, and `discover-adoptable`, which runs git in any folder it is given |

- **Destructive verbs** (blocked with `MCP_FORBIDDEN` in `standard`/`readonly`, audited in `full` to `stderr` or `daemon.log`): `delete`, `land`, `publish`, `remove-worktree`, `worktree-reclaim`, `rewind`, `tab-close`, `batch`, `session-move`, `issue-delete`, `routine-delete`, `note-delete`, `github-logout`, `machine-update`.
- **Privileged browser actions** (blocked with `MCP_FORBIDDEN` in `standard`/`readonly`, audited in `full`): `web` with `--action eval`, `--action fetch`, or `--action batch` containing `eval` / `--steps-file` (since they access authenticated session cookies and arbitrary JS).
- **Files outside the worktree** (blocked with `MCP_FORBIDDEN` in `standard`/`readonly`): `worktree-file`, `worktree-file-part` and `worktree-diff-file` read only files inside the task's worktree, and `--dir` of `worktree-files` and `worktree-search` takes only a folder inside it; `worktree-text` reads and `worktree-write` writes only there (`worktree-write` not at all in `readonly`), after resolving symlinks. Git folders are closed to both reads and writes, under any name: `.git`, a `--separate-git-dir` folder, a bare repo. The folder is held open while a file is used, so swapping it for a link meanwhile leads nowhere; lists, searches and diffs from git are compared with the files through that same folder before they are returned. A disk that has no such handles (exFAT on macOS) is refused, and on Windows the path is only checked first. Files deleted from the worktree are left out of `worktree-files`. The limit follows a task to another machine; one whose Rove is too old to apply it answers `MACHINE_VERSION_SKEW`. A file sent by path (`--prompt-file`, `page-publish --file`, `bot-create --soul-file` and `--from`, `memory-add --text-file`) must be inside the worktree of the call's `--task-id`; without one the call is refused, so pass the text itself. `web` screenshots go to a temp file: `--out`, or `out` in a batch step, is refused. `full` uses any file you can read. This stops a client from handing over a file by its path; it is not a sandbox. In `standard` a client can still start agents, choose the command they run and open a session in any folder, so give `readonly` to a client you do not trust.
- **Excluded verbs** (never exposed): `watch`, `pane-open`, `pane-close`, `pane-graphics`, `prompt`, `engine-report`, `report`, `theme-import`, `github-login`, `github-sync`, `github-apply`.
- **Loopback-only HTTP:** rejects bind hosts other than `127.0.0.1` or `::1` and non-loopback `Host`/`Origin` headers. The 256-bit Bearer token lives in `~/.rove/mcp-token` (mode `0600`).
- **Keep-alive:** while HTTP MCP is enabled, `rove-daemon` stays running after all UI windows close.

## See also

- [Configuration → MCP server](./CONFIGURATION-REFERENCE.md#mcp-server)
- [`rove api` reference](./API.md)
- [Forward remote MCP servers](./MACHINES-WORKSPACE.md#forward-remote-mcp-servers)
