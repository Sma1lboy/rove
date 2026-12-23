# What a paired computer can do

A computer you [paired through the relay](MACHINES-RELAY.md) can do what you can do on the host. You can narrow that, or end it at once.

![Three requests from a laptop reach the host after it ran inbound deny terminals: listing sessions and sending a message pass, running a command is refused](assets/automation/machines-relay-access.svg)

## See who is paired, and cut them off

Run these on the host:

```bash
rove machine pairs                # who is paired, and when each last connected
rove machine revoke laptop        # by name or id; ends its connection at once
```

From the other side, `rove machine remove gpu` asks the host to forget the pairing. If the host is offline, the pairing stays valid there, and the command tells you to run `revoke`.

## Limit what it can do

By default a paired computer can start, message, stop and delete sessions, read files and diffs, open terminals and run commands. To close terminals and refuse direct commands (`rove machine exec`), run this on the host:

```bash
rove machine inbound deny terminals
```

Sessions whose engine runs on the host still work, so the paired computer can still have an agent run commands. To stop that too, also deny `create`, `drive`, `edit`, `workitems`, `routine` and `land`. Sessions with the agent on the other computer do not work with `terminals` denied, because they run commands. `rove machine inbound` shows what is denied now ([Inbound policy](MACHINES-RUN.md#inbound-policy)).

Some things are always refused: stopping the daemon, changing settings, and managing connectors, mods or the inbox.

A refused request returns `INBOUND_DENIED` or `MACHINE_INBOUND_DENIED`. A refused command exits with 255.

## See what it ran

The host writes each command and its folder to `~/.rove/daemon.log`.

## How it is protected

- The relay passes on encrypted data and cannot read it.
- The pairing code only finds the other computer. The check code you type proves nobody is in between.
- The host opens no port. Its other local ports stay out of reach.
- Pairing keys are in `~/.rove/machine-relay/`, readable only by you.

Pairing a phone or opening `rove --web` gives none of this access.

## See also

- [Pair through the relay](MACHINES-RELAY.md)
- [Sign-in and remote access](WEB-SECURITY.md)
