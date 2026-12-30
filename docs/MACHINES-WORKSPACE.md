# Agent here, work there

`rove api add --machine <alias>` (or `--workspace-on <alias>`) runs the agent on this machine while its git worktree and shell commands live on `<alias>`. The remote machine needs Rove and git, with no engine or login required. It works over SSH and through a relay pairing alike ([Pair through the relay](MACHINES-RELAY.md)).

![With --workspace-on, the engine runs on the local hub while git worktree edits and rx shell commands execute on the remote machine over SSH](assets/automation/machines-workspace.svg)

```bash
rove api add --machine deck --repo sma1lboy/rove --prompt "fix the flaky test"
```

- **No worktree / plain folder:** pass `--no-worktree` (or toggle Worktree off in the web composer) to edit a remote checkout or non-git folder in place. Branch flags return `NOT_A_REPO` on non-git folders.
- **Fallback to remote engine:** flags that split or isolate work (`--count`, `--agents`, `--fork`, `--worktree-only`, `--workspace`, `--isolate-in`, multiple `--repo`) run in the remote daemon like `--engine-there`.
- **Running commands remotely:** `rx '<command>'` executes inside the remote worktree over the existing SSH connection (on Windows in Git Bash, each call over an SSH connection of its own), or through the relay for a paired machine. Claude Code automatically routes its Bash and file tools remotely while keeping `rove` commands local. `rx --help` prints how to use `rx` itself; `rx 'ls --help'` runs over there.
- **Interrupting a command:** stopping `rx`, or losing the connection, also ends the command and everything it started over there: a polite stop first, a forced one two seconds later. A server left in the background by a command that has already finished keeps running. `rx '…' | head` behaves as it does locally: the command finishes unless it writes again. A command you stop while its input is still open, from a pipe that has not ended or a terminal, keeps running unless the connection is lost. This needs `perl` on the remote machine, which macOS and most Linux systems have; without it an interrupted command keeps running there. On Windows the command and everything it started are ended at once, with no polite stop first, as soon as Windows sees that the connection closed. When the network fails without a word, Windows can take much longer to see that.
- **Files and deletion:** **Files**, diffs, and new shell tabs read the remote worktree. Deleting the session removes the remote worktree (keeps the branch); if the machine is offline, deletion requires `--force` and leaves the remote worktree behind.

- **Pages:** a dev server started with `rx` opens in the Browser panel like a local one ([Pages on another computer](BROWSER-DEV-MACHINES.md)).

## Forward remote MCP servers

Expose an MCP server running on a remote machine (such as its local browser) to local Claude Code sessions working on that machine:

```bash
rove machine mcp win chrome http://127.0.0.1:12306/mcp   # forward as chrome-win
rove machine mcp win                                     # list forwards
rove machine mcp win chrome --clear                      # remove forward
```

Stored per machine in `state.json` (`machines.<alias>.mcp`). SSH machines only: a relay pairing carries only Browser panel pages, not other ports.

This forwards *other* MCP servers from a remote machine into Rove sessions. To expose **Rove itself** as an MCP server for external clients, see [MCP server](./MCP.md) (`rove mcp`).
