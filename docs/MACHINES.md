# Machines

Connect multiple computers over SSH and view all their sessions in one sidebar. Rove opens no network ports: it forwards each remote daemon's Unix socket over SSH. Without SSH, pair two computers through the Rove relay instead ([Pair through the relay](MACHINES-RELAY.md)).

![Local TUI, web, and phone clients talk to the hub daemon, which forwards each remote daemon's Unix socket over SSH without opening network ports](assets/automation/machines-hub.svg)

## Requirements

- Rove installed on both machines (`curl -fsSL https://rove.run/install.sh | sh`; `machine add` can install it remotely). Either side can be Windows ([below](MACHINES-WINDOWS.md)).
- SSH access to the remote machine (`~/.ssh/config` `Host` entries work as-is), or a relay pairing (`rove machine pair` there, `rove machine add --code` here; [details](MACHINES-RELAY.md)).

Your local daemon holds the SSH connections and shares them with every open TUI, web client, and phone app.

## Add, check, and remove a machine

On the web, open **Add or manage machines…** from the command palette, Connectors → Machines, or the machine menu of a new session. Pick a host from `~/.ssh/config` or type its SSH address:

- **First connection:** Rove shows the machine's key fingerprint and connects only after you press **Trust and connect**. A key that changed since the last connection is reported, never trusted for you.
- **Login refused:** Rove shows a command to copy. Run it once in a terminal on this computer, type your password for that machine there, then press **Check again**.
- **Rove missing or too old:** a button installs or updates it, next to the exact command it runs there.

The same dialog checks an offline machine again, renames it (the alias used by the CLI stays), updates its Rove, and removes it. Relay pairings are added from the terminal.

From a terminal:

```bash
rove machine add narwhal
rove machine add nahuel@mac-mini.local --alias narwhal
```

| Flag | Default | Effect |
|---|---|---|
| `--alias <name>` | Target name or remote hostname | Sidebar label for the machine |
| `--port <n>` | From `ssh_config` | SSH port |
| `--identity <file>` | `ssh-agent` / `ssh_config` | SSH private key path |
| `--yes` | Off | Run offered repairs without prompting |

`add` checks SSH, verifies the remote daemon, and learns the remote login shell's `PATH`. When something is missing in an interactive terminal, it offers a one-step fix:

- **No accepted SSH key:** creates a passphrase-less key (`~/.rove/ssh/hub_ed25519`) and adds it to remote `~/.ssh/authorized_keys` (revoke by deleting the `rove-hub@<host>` line there).
- **Rove missing or too old:** installs Rove or runs `rove update` on the remote host.

Other management commands:

```bash
rove machine doctor [alias]     # re-check SSH, PATH, and versions; exits 1 on error
rove machine list               # list registered machines
rove machine remove narwhal     # unlink locally; leaves remote daemon and worktrees untouched
rove machine update [alias]     # update remote Rove to match this machine's channel
```

**Remote machines auto-update by default** when they connect running an older build than this machine (once idle; never downgraded; Windows excluded). Disable with `"machines.autoUpdate": false` in `state.json`.

## What you see

Remote workspaces appear in the same sidebar with a dotted cloud mark (amber when offline; hover shows machine and version). Offline machines stay visible and reconnect automatically, within 30 seconds of coming back. While the link is down, the web and terminal sidebars keep remote sessions listed and stop showing their last activity as current. Reconnecting restores the activity reported by the remote daemon. A tab that exited during the outage no longer appears to be running.

- **Same repo on two machines:** TUI labels it `rove` locally and `narwhal:rove` remotely. The web client merges both under one workspace header by repo ID, with each session still running on its own machine.
- **Machines dialog (web):** shows each machine's address, connection status, version and sessions, and says why a machine is not connected and what to do next.
- **Back at the computer running the agent:** open **Add or manage machines… → Sessions on this machine** and select the session. If you started it from another computer with **Everything there** (`--engine-there`), you can continue the same conversation here without adding that computer back. If only the files are here, the session stays on the computer running the agent.
- **A remote session's menu (terminal):** rename, branch, engine, order, checks and New shell act on the remote machine. New session, Continue in another engine, Run again, Open in editor and Fix checks are left out: do those from Rove on that machine.
- **A dropped link (terminal):** the pane says the connection was lost, not that the process exited. `F5` reconnects.
- **Removing a machine:** sessions running there leave the list and keep running there. Sessions whose agent runs here but whose files are there stay listed, but their files, diffs and pull requests cannot be opened until the machine is added again at the same address.

## Move a session to another machine

Move a stopped session to another machine, or bring one home, with its branch, its uncommitted work and its conversation:

```bash
rove api session-move --task-id ID --to narwhal --dry-run   # check first, move nothing
rove api session-move --task-id ID --to narwhal
rove api session-move --task-id ID --to local --delete-source
```

| Flag | Effect |
|---|---|
| `--to <alias>` / `--to local` | Target machine |
| `--target-repo <path>` | The repo's checkout on the target. Default: the checkout there with the same origin or root commit |
| `--dry-run` | Run the checks and report the branch, unpushed commits, changed files and whether a transcript was found |
| `--delete-source` | Delete the source session once the target matches it (its branch is kept) |

- **What moves:** the branch's commits (a `git bundle` of what no remote has yet), the uncommitted and untracked files (gitignored files stay), and the engine's transcript when the engine says where it keeps it. Claude does. For other engines the move still happens and reports `transcriptMoved: false`; continue with `send`.
- **On the target:** a new session on the same branch, with the changes left uncommitted. With a transcript, tab 1 picks the conversation up when you open it (`rove api tab-revive`, also in the reply's `nextCommandArgs`).
- **Safe by default:** the source session is kept unless you pass `--delete-source`, and it is deleted only after the target's `HEAD` and changed-file count match it. If anything fails after the target session was made, that session is removed and the source is left as it was.
- **Refused:** a running engine (`TASK_RUNNING`: stop it or wait until it is idle), a session spanning several repos, one with no worktree of its own, a detached `HEAD`, the same machine on both ends, a target with no checkout (`NO_REMOTE_CHECKOUT`), and a branch name the target repo already has (`BRANCH_EXISTS`).
- The command runs on this machine, so both ends must be this machine or one registered here. Windows machines are not supported yet.

## What this release does not do yet

- No leader election or failover; each machine owns its own sessions.
- The hub SSH key is not restricted via `authorized_keys command=…`.

## Not the same as `rove add --remote`

`rove add --remote` drives a remote repo over SSH when the far machine does **not** run Rove. Machines require Rove on both sides.

## In this section

- [Run work on a machine](MACHINES-RUN.md)
- [Limit what other machines may do](MACHINES-INBOUND.md)
- [Run one command on a machine](MACHINES-EXEC.md)
- [Pair through the relay (no SSH)](MACHINES-RELAY.md)
- [What a paired computer can do](MACHINES-RELAY-ACCESS.md)
- [Agent here, work there](MACHINES-WORKSPACE.md)
- [Reverse tunnel](MACHINES-TUNNEL.md)
- [E2B sandbox](MACHINES-SANDBOX.md)
- [Windows machines](MACHINES-WINDOWS.md)

## See also

- [API → Run a verb on another machine](API.md#run-a-verb-on-another-machine)
- [Worktrees](WORKTREES.md)
- [Web client](WEB.md)
