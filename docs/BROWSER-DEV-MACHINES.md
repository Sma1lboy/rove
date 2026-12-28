# Pages on another computer

When a session's files are on another computer, `localhost` in the Browser panel is that computer. You see its page here without opening a port.

![A dev server on another computer opens in the Browser panel on this one: Rove carries the page over its SSH connection to port 5173 there](assets/clients/localhost-far.svg)

Open the port as usual, or let the agent over there do it:

```bash
rove api panel-show --view browser --url http://localhost:5173
```

The computer's name shows beside the address. It works for a session on [another computer](MACHINES.md), and for one whose [agent is here and files are there](MACHINES-WORKSPACE.md). Your phone sees the same page.

The same port on two computers has two addresses, so logins and storage stay apart.

## Through the relay

A computer you [paired](MACHINES-RELAY.md) works the same. Rove on it must be new enough, and it must allow `terminals` ([Limit what other machines may do](MACHINES-INBOUND.md)). Pages count toward the relay's 2 GB a day.

## When it does not open

The panel names the computer and the reason, and tries again every two seconds:

- the computer is not connected
- nothing listens on the port
- its SSH server refuses to forward ports (`AllowTcpForwarding no`)

## Not supported yet

- Cloud sandboxes, and `https://localhost` pages on another computer.
- `rove api web` in Rove Desktop opens the `localhost` of the computer Rove Desktop runs on.
- From a Windows computer, pages with many files open slowly. This direction is not tested.

## See also

- [Dev servers](BROWSER-DEV-SERVERS.md)
- [Where a preview opens](BROWSER-DEV-ADDRESSES.md)
