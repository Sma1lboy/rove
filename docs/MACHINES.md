# Machines

Connect multiple computers over SSH and view all their sessions in one sidebar. Rove opens no network ports: it forwards each remote daemon's Unix socket over SSH.

## Requirements

- Rove installed on both machines (`curl -fsSL https://rove.run/install.sh | sh`; `machine add` can install it remotely). Either side can be Windows ([below](#a-windows-machine)).
- SSH access to the remote machine (`~/.ssh/config` `Host` entries work as-is).

Your local daemon holds the SSH connections and shares them with every open TUI, web client, and phone app.

## Add, check, and remove a machine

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

Remote workspaces appear in the same sidebar with a dotted cloud mark (amber when offline; hover shows machine and version). Offline machines stay visible and reconnect automatically.

- **Same repo on two machines:** TUI labels it `rove` locally and `narwhal:rove` remotely. The web client merges both under one workspace header by repo ID, with each session still running on its own machine.
- **Machines page (web):** shows connection status, version skew, and `rove machine doctor <alias>` hints for machines that have no rows yet or failed to connect.

## Reverse tunnel (when the remote cannot dial you)

If another machine (for example behind NAT or WSL) needs to be reached from `mac`, run on the behind-NAT machine:

```bash
rove machine tunnel mac --install
```

This installs a persistent `ssh -N -R` service (systemd user unit on Linux/WSL, launchd agent on macOS) forwarding `127.0.0.1:2222` on `mac` to local port `22`, then register it on `mac` with `rove machine add <you>@127.0.0.1:2222`.

| Flag | Default | Effect |
|---|---|---|
| `--install` | Dry-run only | Install and start the background tunnel service |
| `--uninstall` | — | Remove the tunnel service |
| `--remote-port <n>` | `2222` | Loopback port opened on the target machine |
| `--local-port <n>` | `22` | Local `sshd` port to expose |

On WSL, systemd must be enabled (`[boot] systemd=true` in `/etc/wsl.conf`).

## Run commands on a machine

**A daemon running `rove daemon start --resident` can dispatch to every machine registered on it. Guard its web/bridge token like an SSH key.**

Every `rove api` verb accepts `--machine <alias>`, and passing a remote `--task-id` routes automatically ([API](API.md#run-a-verb-on-another-machine)):

```bash
rove api add --machine narwhal --repo /home/nahuel/rove --prompt "fix the flaky test"
rove api add --machine narwhal --engine-there --repo /home/nahuel/rove --prompt "fix the flaky test"
```

By default, `add --machine` runs the engine **locally** against the remote worktree ([below](#run-the-agent-here-keep-the-work-there)). Add `--engine-there` to run the engine on the remote machine instead.

### Inbound policy

Machines accept all forwarded verbs by default. Restrict what remote hubs may run on this machine:

```bash
rove machine inbound                   # show current policy
rove machine inbound deny land         # refuse land and publish
rove machine inbound allow land
```

Classes match `rove api schema --group` (`read`, `create`, `drive`, `edit`, `lifecycle`, …) plus `land` and `credentials`. Refused calls return `INBOUND_DENIED`. Stored locally in `state.json` (`machineInbound`).

### GitHub credentials

Rove stores no GitHub token; each machine uses its own `gh` login. Open **Connectors → GitHub** in the web client (or run `rove api github-status --machine <alias>`) to see each machine's account:

- **Connect** signs the hub in via GitHub device flow and automatically signs in signed-out online machines (never overwrites a machine signed into a different account).
- **Use Rove's account** (`rove api github-sync --to <alias>`) copies the hub's `gh` token over the forwarded socket without logging or storing it.
- **Disconnect** signs out the hub's `gh` CLI for all tools.

Block remote credential changes on a machine with `rove machine inbound deny credentials`.

## Run the agent here, keep the work there

`rove api add --machine <alias>` (or `--workspace-on <alias>`) runs the agent on this machine while its git worktree and shell commands live on `<alias>`. The remote machine needs Rove and git, with no engine or login required.

```bash
rove api add --machine deck --repo sma1lboy/rove --prompt "fix the flaky test"
```

- **No worktree / plain folder:** pass `--no-worktree` (or toggle Worktree off in the web composer) to edit a remote checkout or non-git folder in place. Branch flags return `NOT_A_REPO` on non-git folders.
- **Fallback to remote engine:** flags that split or isolate work (`--count`, `--agents`, `--fork`, `--tier`, `--worktree-only`, `--workspace`, `--isolate-in`, multiple `--repo`) run in the remote daemon like `--engine-there`.
- **Running commands remotely:** `rx '<command>'` executes inside the remote worktree over the existing SSH connection (Git Bash on Windows). Claude Code automatically routes its Bash and file tools remotely while keeping `rove` commands local.
- **Files and deletion:** **Files**, diffs, and new shell tabs read the remote worktree. Deleting the session removes the remote worktree (keeps the branch); if the machine is offline, deletion requires `--force` and leaves the remote worktree behind.

### Forward remote MCP servers

Expose an MCP server running on a remote machine (such as its local browser) to local Claude Code sessions working on that machine:

```bash
rove machine mcp win chrome http://127.0.0.1:12306/mcp   # forward as chrome-win
rove machine mcp win                                     # list forwards
rove machine mcp win chrome --clear                      # remove forward
```

Stored per machine in `state.json` (`machines.<alias>.mcp`).

## Working on a remote task

Open a remote session in the TUI or web client just like a local one: terminals attach live, dead tabs reopen remotely, and **Files** / diffs read the remote worktree. Opening a file in an external editor and syncing with base stay on the host that holds the files.

- **`--machine auto`:** picks the machine with the lowest load per core among hosts that have the repo (prefers the local machine unless another is lower by more than `0.25`).
- **Base and landing:** an unpushed base branch is refused (`UNPUSHED_BASE`). Running `land` on a remote session pushes the branch and opens a PR (`publish`).

## Repos are named by id, not path

Pass a repo ID (`owner/name`, `host/owner/name`, or full remote URL) instead of a machine-specific path:

```bash
rove api add --machine narwhal --repo sma1lboy/rove --prompt "fix the flaky test"
```

- **Checkout matching:** prefers the marked primary checkout, then a clean checkout, then the first found. Forks (same root commit, different origin) require `--allow-fork`.
- **Auto-clone:** pass `--clone` to clone missing repos into `~/.rove/repos/<host>/<owner>/<name>`.
- **Primary checkout:** mark the default checkout on each machine with:

```bash
rove machine primary ~/code/rove
rove machine primary                    # list marks
rove machine primary ~/code/rove --clear
rove api repo-list --machine narwhal    # inspect remote checkouts
```

In the web composer, pick a target machine from the machine chip to list its repos, clone missing ones, or switch **Agent runs on** in the `⋯` menu.

## An E2B sandbox

Run a session's files and commands inside an [E2B](https://e2b.dev) cloud sandbox while the agent runs locally. Multiple sessions can share one sandbox.

**E2B sandboxes incur cloud usage charges until closed.** Sandboxes stop billing when their last session is deleted, after 1 hour idle (Hobby caps at 1 hour; Pro allows 24 hours), or when closed manually.

### Connect E2B

Paste your API key in **Connectors → E2B**, set `E2B_API_KEY` (or `~/.env`), or run:

```bash
rove machine sandbox login e2b
```

Keys are verified and saved to `~/.rove/e2b.json` (mode `0600`).

**GitHub token opt-in:** by default, sandboxes receive no GitHub token (only public repos clone). Allowing it passes your `gh auth token` as `GH_TOKEN` into new sandboxes, where anyone with sandbox access can read it. Toggle with `rove machine sandbox github allow` or `deny`.

### Open, use, and close

```bash
rove machine sandbox new e2b          # prints alias, e.g. e2b-i8f3k2ab
rove api add --workspace-on e2b-i8f3k2ab --clone --repo sma1lboy/rove --prompt "fix the flaky test"
rove api add --sandbox e2b --repo sma1lboy/rove --prompt "update the docs"   # opens a new sandbox
rove machine sandbox list
rove machine sandbox close e2b-i8f3k2ab
```

Opening a sandbox takes 30–45 seconds (Debian, 2 cores, ~470 MB RAM, installs Rove `next`). Closing a sandbox deletes everything left inside it. In the web composer, pick **New E2B sandbox** from the machine chip or close it from the Machines dialog.

Not supported yet: sandbox snapshots/pause, other providers, `rove machine mcp`, and the TUI new-session machine picker.

## A Windows machine

Enable OpenSSH Server in an elevated PowerShell on Windows:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Set-Service sshd -StartupType Automatic; Start-Service sshd
```

Then register from your hub:

```bash
rove machine add jackson@192.168.1.45 --alias win
```

- **Administrator keys:** OpenSSH on Windows reads `%ProgramData%\ssh\administrators_authorized_keys` (restricted to `Administrators` and `SYSTEM`) instead of `~\.ssh\authorized_keys`:

```powershell
Add-Content "$env:ProgramData\ssh\administrators_authorized_keys" '<public key>'
icacls.exe "$env:ProgramData\ssh\administrators_authorized_keys" /inheritance:r /grant "*S-1-5-32-544:F" /grant "SYSTEM:F"
```

- **PowerShell profile output:** guard banners with `if (-not [Console]::IsOutputRedirected) { … }` to avoid slowing every connection.
- **Stdio relay:** Windows uses stdio relaying automatically. On any Unix host whose `sshd` disables Unix-socket forwarding, set `ROVE_MACHINE_TRANSPORT=stdio`.

## What this release does not do yet

- No leader election or failover; each machine owns its own sessions.
- The hub SSH key is not restricted via `authorized_keys command=…`.

## Not the same as `rove add --remote`

`rove add --remote` drives a remote repo over SSH when the far machine does **not** run Rove. Machines require Rove on both sides.

## See also

- [API → Run a verb on another machine](API.md#run-a-verb-on-another-machine)
- [Worktrees](WORKTREES.md)
- [Web client](WEB.md)
