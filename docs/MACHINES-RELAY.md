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

After that, `gpu` behaves like any other machine: its sessions show in the same sidebar (TUI and web), and `rove api … --machine gpu` and remote task ids route to it. It keeps working after `machine pair` exits and after either daemon restarts; a dropped link reconnects by itself.

| Flag | Where | Effect |
|---|---|---|
| `--alias <name>` | `add` | Sidebar label (default: the host's name) |
| `--server <url>` | `pair`, `add` | A self-hosted relay. Both sides must use the same one. Default: the relay `rove --web` is set to (`relayServer` in `~/.rove/bridge/config.json`), else `https://relay.sma1lboy.me`. Only `https://`, or `http://` to this computer |

The host's daemon carries the link, so it has to be running there. `pair` starts it; to keep the host reachable after a reboot, run `rove daemon autostart on` there. A host with pairings does not idle-stop.

## See and cut off pairings (on the host)

```bash
rove machine pairs                # id, the other computer, when it was paired and last connected
rove machine revoke <id|name>     # its open connection stops at once; it cannot reconnect
```

On the controlling computer, `rove machine remove gpu` asks the host to forget the pairing and says whether it confirmed. When the host is offline it only forgets it locally, and says to run `revoke` on the host.

## What a paired computer can do

The same as an SSH hub can through Rove: list, start, message, stop and delete sessions; read their files and diffs; open terminals and run commands in them as the host's user. The host decides, not the other side:

- Every request is checked on the host against `rove machine inbound` ([Run work on a machine](MACHINES-RUN.md#inbound-policy)), including terminal access (class `terminals`) and the sidebar's own reads (class `read`). A refused request returns `INBOUND_DENIED` or `MACHINE_INBOUND_DENIED`.
- Requests the sidebar and `rove api` do not need are refused outright: stopping the daemon, settings, connectors, mods, the inbox, MCP and gateway control, among others. Subscriptions are limited to session data (no settings, state file or machine list).
- `rove api` verbs arrive marked as coming from `relay:<that computer's name>`, whatever the other side sends.

## What it does not do

- **The agent always runs on the host.** `add --machine gpu` runs the engine there (as `--engine-there` does over SSH), so the engine must be installed and signed in on the host. `--workspace-on gpu`, `session-move` and anything else that needs SSH is refused with `MACHINE_RELAY_NO_SSH`; nothing runs on the wrong computer.
- **No remote update.** Auto-update and `rove machine update gpu` need SSH; run `rove update` on the host.
- **Traffic always goes through the relay.** No direct connection yet. The hosted relay allows 2 GiB a day per pairing.

## Security

- The relay forwards encrypted bytes and cannot read them. Each connection runs relay-kit's end-to-end handshake (ECDH P-256, AES-GCM), the one phone pairing uses.
- The pairing code only finds the other computer and is used once. The pairing handshake commits to its key before seeing the other side's, so a relay in the middle cannot make both screens show the same check code. Approval then hands the controlling computer a random 256-bit key for that pairing alone.
- Keys live in `~/.rove/machine-relay/` (owner-only files), never in `state.json`, and apart from the web and phone tokens. Logs name pairings by id.
- The host opens no port. It reaches only its own daemon and terminal sockets for a paired computer, never other local ports.
