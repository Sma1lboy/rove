# ADR 0030 — Pairing machines through the Rove relay

- Status: accepted
- Date: 2026-12-19

## Context

`rove machine pair` / `rove machine add --code` let two computers behind NAT reach each other through the hosted relay (`packages/rove-relay`) without SSH. The code lives in `packages/rove-core/src/machines/relay/` and `packages/rove/src/machines/relay-gate.ts`, which are comment-free paths, so the rules that keep it safe are written here. User-facing behaviour is in `docs/MACHINES-RELAY.md`.

## Decision

### Pairing (`pair.ts`)

1. The short code only keys a throwaway room. The handshake is relay-kit's ECDH key schedule keyed with the code, plus a commitment to the controller's key, so a relay in the middle cannot choose keys that give both screens the same six-digit check code. The host's person types the check code shown on the controller.
2. An offer answers one controller. A second one using the same code is closed at once and hears "no computer is waiting".
3. The host mints the pairing id and a 32-byte secret only after approval, and saves them only after the controller answers `got` for that id. A controller that drops in between leaves no grant behind. Approving stops the code's expiry timer, so a grant in progress is never reported as expired; an approval typed after expiry grants nothing.
4. After sending `no` the host waits (up to 3 s) for the controller to close before the CLI exits, so the refusal is delivered instead of looking like a missing host.

### Storage (`store.ts`)

5. One file per pairing under `~/.rove/machine-relay/{hosts,links,seen}/<id>.json`, 0600 in a 0700 directory, ids checked against 16 hex digits. Saving is an atomic rename and revoking an unlink, so two processes never read-modify-write a shared file and a revoked pairing cannot be written back.
6. Removing a file that is already gone returns false; any other failure throws. `machine revoke`, the host's handling of `forget` and `machine remove` report that failure instead of success, and the host sends no `forgot` when it could not forget.

### Host (`host.ts`, `relay-gate.ts`)

7. The host checks the pairing file on every inbound frame, so a revoke stops the next keystroke, not the next one-second reconcile.
8. Every request on both streams goes through `relayGate`, default-deny. `api.invoke` is restamped `forwarded:true, from:"relay:<peer>"` so the daemon applies `machine inbound` per verb; everything else is mapped to an inbound class here.
9. `subscribe` keeps only real channel names from the session-data list. The daemon reads an empty or missing list as every channel, so a subscribe left with none is refused.
10. Relay output is paused while the relay socket holds more than 4 MiB (polled every 50 ms; a drain event would replace the poll if throughput matters).

### Controller (`link.ts`, `ssh-args.ts`)

11. A relay machine's local sockets are named after the pairing and the process (`d.<id8>.<pid36>.sock`). No process borrows another's link, so a reused alias never reaches an old pairing, and a short CLI never carries the daemon's traffic or waits on it to exit. Each process removes its own sockets on exit.
12. Bun's `ws` cannot be unref'd, so a link with no open streams closes itself after 1.5 s; the next stream reconnects it.
13. A relay machine has no SSH target: `machineSshArgs` and `sshTargetOf` throw `MACHINE_RELAY_NO_SSH`, auto-update skips it, and sessions on it always run the agent on the host.
