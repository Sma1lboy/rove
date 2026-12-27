# Pair through the relay (no SSH)

Control another computer's sessions when neither one can open a port. Both computers connect out to the Rove relay, so you need no public address, VPN or `sshd`.

![The host prints a one-time code, the other computer enters it and shows a six-digit check code, the host types that code to approve, and the machine then appears in the sidebar](assets/automation/machines-relay.svg)

**A paired computer has the same reach as an SSH key.** It can run any command as your user on the host. Pair only computers you trust, and see [what it can do](MACHINES-RELAY-ACCESS.md).

## Pair two computers

On the computer you want to control (the host):

```bash
rove machine pair
```

It prints a code such as `ABCD-1234`. The code works once, for 10 minutes. On the computer you control it from:

```bash
rove machine add --code ABCD-1234 --alias gpu
```

That computer now shows a six-digit check code. Type it on the host to approve, or press Enter to refuse.

`gpu` then appears in your sidebar like any other machine, and stays there after restarts. To keep the host reachable after a reboot, run this on it:

```bash
rove daemon autostart on
```

| Flag | On | What it does |
|---|---|---|
| `--alias <name>` | `add` | Name in your sidebar. Default: the host's name |
| `--server <url>` | both | Use your own relay. Must match on both sides |

## Work in a worktree there, with the agent here

```bash
rove api add --machine gpu --repo /home/me/app --prompt "fix the flaky test"
```

The agent runs here, with your engine and sign-in. The worktree and the commands are on `gpu`, which needs only Rove and git ([Agent here, work there](MACHINES-WORKSPACE.md)).

To run the engine on `gpu` instead, add `--engine-there`. To run a single command there, use [`rove machine exec`](MACHINES-EXEC.md).

## What needs SSH

| You want to | Over the relay |
|---|---|
| Reach an MCP server on `gpu` | Not possible. Only pages in the [Browser panel](BROWSER-DEV-SERVERS.md#pages-on-another-computer) reach its ports |
| Move a session to `gpu` | Refused with `MACHINE_RELAY_NO_SSH` |
| Update Rove on `gpu` from here | Run `rove update` on `gpu` |

The hosted relay allows 2 GiB a day per pairing. If `gpu` answers "too old to run commands through the relay", update Rove there.

## See also

- [What a paired computer can do](MACHINES-RELAY-ACCESS.md): limit it or cut it off
- [Machines](MACHINES.md): connect over SSH instead
