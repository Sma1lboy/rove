# Pair through the relay (no SSH)

Two computers that both sit behind NAT can still share one sidebar. Neither needs a public address, an open port, a VPN or `sshd`: both connect out to the Rove relay, the same one `rove --web` uses for phones.

## Pair two computers

On the computer you want to control (the host):

```bash
rove machine pair
```

It prints a code such as `ABCD-1234`, valid once and for 10 minutes. On the computer you control it from:

```bash
rove machine add --code ABCD-1234 --alias gpu
```

The second computer prints a six-digit check code. The host shows who is asking, what they will be able to do, and asks for that check code: type the digits the other screen shows to approve, or press Enter to refuse. A refused, expired or mistyped pairing saves nothing on either side.

After that, `gpu` behaves like any other machine: its sessions show in the same sidebar (TUI and web), `rove api … --machine gpu` and remote task ids route to it, and a session can keep its agent on this computer while its worktree and commands are on `gpu` ([below](#work-in-a-worktree-there-with-the-agent-here)). It keeps working after `machine pair` exits and after either daemon restarts; a dropped link reconnects by itself.

| Flag | Where | Effect |
|---|---|---|
| `--alias <name>` | `add` | Sidebar label (default: the host's name) |
| `--server <url>` | `pair`, `add` | A self-hosted relay. Both sides must use the same one. Default: the relay `rove --web` is set to (`relayServer` in `~/.rove/bridge/config.json`), else `https://relay.sma1lboy.me`. Only `https://`, or `http://` to this computer |

The host's daemon carries the link, so it has to be running there. `pair` starts it; to keep the host reachable after a reboot, run `rove daemon autostart on` there. A host with pairings does not idle-stop.

## Work in a worktree there, with the agent here

```bash
rove api add --machine gpu --repo /home/me/app --prompt "fix the flaky test"
```

The agent runs on this computer with this computer's engine and sign-in. `gpu` cuts a git worktree under its own `~/.rove/projects/<repo>-<hash>/<name>` and runs the session's commands in it; its other sessions' worktrees stay where they are (`~/.rove/worktrees` or its `worktree.basePath`). `gpu` needs Rove and git: no engine, no engine account, no SSH. Everything in [Agent here, work there](MACHINES-WORKSPACE.md) applies (`rx`, Files, diffs, shell tabs, `--no-worktree`); deleting the session removes the worktree on `gpu` and keeps the branch. `--engine-there` runs the engine on `gpu` instead, and the web composer asks which under **Agent runs on**.

## Run one command there

```bash
rove machine exec gpu 'uname -a'
rove machine exec --cwd /home/me/app gpu 'git status --short'
rove machine exec --cwd /home/me/app gpu 'cat > notes.txt' < notes.txt      # send a file
rove machine exec --cwd /home/me/app gpu 'cat build/report.pdf' > report.pdf # fetch one
```

The command runs under `/bin/sh` on `gpu` as its user, in its home folder or `--cwd`. stdin, stdout and stderr pass through byte for byte, so a file travels as input or output and never inside the command line. The exit code is the command's own. `255` means Rove could not run it or lost it: stderr says which. "refused", "no directory", "does not answer" and "too old" mean it never started; "the relay link dropped before the command finished" means it had started and its result is unknown, so check before running it again, and `124` means `--timeout <seconds>` ran out. Ctrl-C, a timeout, a dropped link and a revoked pairing all end the command and what it started on `gpu`. `-t` gives it a terminal. The same command works for SSH machines.

| Flag | Effect |
|---|---|
| `--cwd <dir>` | A folder on that computer to run in (default: its home). A missing folder exits 255 |
| `--timeout <seconds>` | End the command after this long and exit 124 (up to 86400; not with `-t`) |
| `-t` | Run it in a terminal there, for interactive programs |

## See and cut off pairings (on the host)

```bash
rove machine pairs                # id, the other computer, when it was paired and last connected
rove machine revoke <id|name>     # its open connection stops at once; it cannot reconnect
```

On the controlling computer, `rove machine remove gpu` asks the host to forget the pairing and says whether it confirmed. When the host is offline it only forgets it locally, and says to run `revoke` on the host.

## What a paired computer can do

The same as an SSH hub can: list, start, message, stop and delete sessions; read their files and diffs; open terminals; run commands and read or write files as the host's user. That is the host account's full reach, so pair only with a computer you would hand an SSH key. Pairing a phone or opening `rove --web` grants none of it: those use their own tokens. The host decides, not the other side:

- Every request is checked on the host against `rove machine inbound` ([Run work on a machine](MACHINES-RUN.md#inbound-policy)), including terminals and commands (class `terminals`) and the sidebar's own reads (class `read`). A refused request returns `INBOUND_DENIED` or `MACHINE_INBOUND_DENIED`, and a refused command exits 255 without running. `rove machine inbound deny terminals` on the host stops commands, shell tabs and agent-here sessions from the other computer; sessions whose engine runs on the host still work.
- The host's daemon log (`~/.rove/daemon.log`) records each command the other computer runs, with its folder.
- Requests the sidebar and `rove api` do not need are refused outright: stopping the daemon, settings, connectors, mods, the inbox, MCP and gateway control, among others. Subscriptions are limited to session data (no settings, state file or machine list).
- `rove api` verbs arrive marked as coming from `relay:<that computer's name>`, whatever the other side sends.

## What it does not do

- **No ports.** The relay carries Rove's own requests and commands, never a TCP port, so `rove machine mcp gpu …` is refused and a dev server on `gpu` is not reachable from this computer.
- **No session move.** `session-move` needs SSH and is refused with `MACHINE_RELAY_NO_SSH`; nothing runs on the wrong computer.
- **Both computers need this version.** A host on an older Rove answers an agent-here session or `machine exec` with "too old to run commands through the relay"; run `rove update` there.
- **No remote update.** Auto-update and `rove machine update gpu` need SSH; run `rove update` on the host.
- **Traffic always goes through the relay.** No direct connection yet. The hosted relay allows 2 GiB a day per pairing, and each command opens its own connection (about half a second).
- **A workspace belongs to its pairing.** After `machine remove gpu` and a new pairing under the same alias, sessions made before refuse to run commands instead of reaching the new computer. Start new ones.

## Security

- The relay forwards encrypted bytes and cannot read them. Each connection runs relay-kit's end-to-end handshake (ECDH P-256, AES-GCM), the one phone pairing uses.
- The pairing code only finds the other computer and is used once. The pairing handshake commits to its key before seeing the other side's, so a relay in the middle cannot make both screens show the same check code. Approval then hands the controlling computer a random 256-bit key for that pairing alone.
- Keys live in `~/.rove/machine-relay/` (owner-only files), never in `state.json`, and apart from the web and phone tokens. Logs name pairings by id.
- The host opens no port. It reaches only its own daemon and terminal sockets for a paired computer, never other local ports.
