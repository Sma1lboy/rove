# MCP server (`rove mcp`)

`rove mcp` exposes Rove's existing [`rove api`](./API.md) contract as an **opt-in Model Context Protocol (MCP) server** for external clients that do not have shell access (Claude Desktop, Cursor GUI, Codex, or custom MCP clients).

**Disabled by default.** Installing or running Rove opens no MCP port and starts no background listener until you opt in.

![Three distinct surfaces: in-session coding agents run rove api and rove skill over shell, external MCP clients opt into rove mcp over stdio or loopback HTTP, and rove machine mcp forwards remote MCP servers over SSH into local sessions](assets/reference/mcp-surfaces.svg)

## When to use `rove skill` vs `rove mcp`

| Caller | Recommended surface | Why |
|---|---|---|
| Coding agent inside a Rove terminal session (`$ROVE_TASK_ID` set) | `rove api` + `rove skill install` | Direct shell access, zero MCP overhead, automatic provenance and dispatcher routing |
| External desktop / GUI / cloud MCP client without shell access | `rove mcp` (stdio or loopback HTTP) | Standard MCP tools generated dynamically from the live `rove api` registry (`ROVE_API_VERSION`) |

> `rove mcp` exposes **Rove itself** as an MCP server. It is distinct from [`rove machine mcp`](./MACHINES-WORKSPACE.md#forward-remote-mcp-servers), which forwards an external MCP server running on a remote machine into local sessions.

## Two transports

### 1. Stdio (on demand, no port, no token)

Best for local desktop clients (Claude Desktop, Cursor, Codex, Claude Code) that spawn a subprocess directly:

```bash
rove mcp                              # default: full mode (includes destructive verbs)
rove mcp serve --mode standard        # blocks destructive verbs (delete, land, publish, …)
rove mcp serve --mode readonly        # read-only mode (alias: --readonly)
```

Stdio opens no listening socket and exits cleanly when the client closes stdin.

### 2. Loopback HTTP (opt-in, Bearer auth)

Best for clients that connect over HTTP (`POST http://127.0.0.1:7879/mcp`):

```bash
rove mcp enable                       # enables 127.0.0.1:7879 in full mode
rove mcp enable --port 7879 --mode readonly
rove mcp status                       # check running state, bind address, and mode
rove mcp token                        # print the Bearer token
rove mcp token --rotate               # rotate immediately (old clients get 401)
rove mcp disable                      # stop listener and persist disabled state
```

You can also toggle the HTTP MCP server, change its permission mode, reveal or rotate the Bearer token, and copy a client config from **Settings → Connectors → Messaging → MCP server** in the web client.

## Client configuration examples

Generate a ready-to-paste snippet for your client with `rove mcp config`:

```bash
rove mcp config --client claude-desktop              # stdio JSON
rove mcp config --client cursor                      # stdio JSON
rove mcp config --client codex                       # stdio TOML
rove mcp config --client claude-code                 # `claude mcp add` command
rove mcp config --client claude-desktop --transport http --show-token
```

By default, HTTP snippets omit the raw token (`<YOUR_ROVE_MCP_TOKEN>`) so pasting them into tickets or screenshots does not leak credentials. Pass `--show-token` to inline the live token.

### Claude Desktop / Cursor (`stdio`)

```json
{
  "mcpServers": {
    "rove": {
      "command": "rove",
      "args": ["mcp"]
    }
  }
}
```

### Claude Desktop / Cursor / generic (`http`)

```json
{
  "mcpServers": {
    "rove": {
      "type": "http",
      "url": "http://127.0.0.1:7879/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_ROVE_MCP_TOKEN>"
      }
    }
  }
}
```

### Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.rove]
command = "rove"
args = ["mcp"]
```

### Claude Code

```bash
claude mcp add rove -- rove mcp
```

## Tool surface

Tools are derived directly from `packages/rove-api`'s live verb registry so schemas never drift from `rove api schema`:

- **Curated direct tools (`rove_*`)** for common workflows: `rove_list`, `rove_get_task`, `rove_context`, `rove_read_output`, `rove_collect`, `rove_search`, `rove_worktree_diff`, `rove_worktree_diff_file`, `rove_worktree_files`, `rove_repo_list`, `rove_engine_list`, `rove_gates`, `rove_add`, `rove_send`, `rove_update`, `rove_interrupt`, `rove_gate_answer`, `rove_todo`, `rove_land`, and `rove_delete`.
- **`rove_schema`** — inspect every verb allowed in the active permission mode and its exact flag definitions.
- **`rove_invoke`** — call any allowed `rove api` verb beyond the curated direct tools using canonical CLI flag names (e.g. `"task-id"`).

Inspect the exact tool list for any mode with `rove mcp tools [--mode readonly|standard|full] [--json]`.

## Permission modes and security

| Mode | Allowed verbs | Blocked verbs |
|---|---|---|
| `full` *(default)* | All MCP-eligible verbs including destructive ones (`delete`, `land`, `publish`, …) | Excluded verbs only |
| `standard` | Read + normal session creation, messaging, and edits | All destructive verbs and excluded verbs |
| `readonly` | Discovery and read verbs only | All writes, destructive verbs, and excluded verbs |

- **Destructive verbs** (allowed by default in `full` mode, annotated `destructiveHint: true`, and blocked with `MCP_FORBIDDEN` in `standard` / `readonly` modes): `delete`, `land`, `publish`, `remove-worktree`, `worktree-reclaim`, `rewind`, `tab-close`, `batch`, `session-move`, `issue-delete`, `routine-delete`, `note-delete`, `github-logout`, `machine-update`. Every destructive call over MCP writes an audit line (`stderr` in stdio mode, `daemon.log` in HTTP mode).
- **Excluded verbs** (never exposed over MCP): CLI-only streaming verbs, TUI/desktop UI controls, and internal session hooks (`watch`, `pane-open`, `pane-close`, `pane-graphics`, `panel-show`, `web`, `prompt`, `engine-report`, `report`, `theme-import`, `github-login`, `github-sync`, `github-apply`).
- **Loopback-only HTTP binding:** the daemon rejects any bind host other than literal `127.0.0.1` or `::1`, and rejects requests with non-loopback `Host` or `Origin` headers to block DNS rebinding and cross-origin browser calls.
- **Bearer token storage:** generated with 256 bits of randomness and stored in `~/.rove/mcp-token` with `0600` permissions (never stored in `state.json`). Rotate at any time with `rove mcp token --rotate`.
- **Keep-alive:** while the HTTP MCP server is enabled and listening, `rove-daemon` stays running even after all TUI/web windows close. Disabling it restores normal idle shutdown.

## Configuration in `state.json`

See [Configuration → MCP server](./CONFIGURATION-REFERENCE.md#mcp-server) for the `mcp.*` keys stored in `~/.config/rove/state.json`.
