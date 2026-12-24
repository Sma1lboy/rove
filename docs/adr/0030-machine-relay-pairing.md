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
12. Bun's `ws` cannot be unref'd, so a link with no open streams closes itself after 1.5 s; the next stream reconnects it. When every caller waiting on an unanswered link aborts, the link is terminated at once, so its 20 s handshake timer never holds a CLI open.
13. A relay machine has no SSH target: `machineSshArgs` and `sshTargetOf` throw `MACHINE_RELAY_NO_SSH`, and auto-update skips it. `machineMcp` returns nothing for it, so no port forward is ever attempted.

### Commands (`exec-host.ts`, `exec-shim.ts`, `machine-exec.ts`)

14. A third stream kind, `exec`, runs one `/bin/sh -c` command in the host's daemon. It is what `--workspace-on` uses in place of SSH: `machineExecArgv` returns a shim (`~/.rove/machines/<alias>/exec`) that calls `rove machine exec`, and `rx`/`rsh` are built from that argv exactly as they are from `ssh`. A host that predates the stream answers `unknown stream`, which the CLI reports as "too old".
15. `exec` is gated as class `terminals` when the stream opens, before anything is spawned: a pairing could already run commands through a terminal, so this adds no reach and one `inbound deny terminals` closes both. At most 32 commands run per connection.
16. The child is its own process group. Closing the stream, a timeout, a revoke and a dropped connection kill the group (SIGTERM, then SIGKILL after 2 s). The host enforces the timeout, so a controller that vanishes cannot leave it running; without one the cap is 24 h.
17. stdout and stderr are paused while the relay socket holds more than 4 MiB. Input the command does not read is buffered up to 64 MiB, then the command is ended (a `drain`-based pause on the controller would replace the cap if large uploads to slow readers matter).
18. The shim carries the pairing id. `machine exec --pairing` refuses when the alias now belongs to another pairing or to an SSH machine, so a workspace made before `machine remove` never runs on the computer that took the alias.
19. `-t` uses the `pty` stream instead (key `machine-exec::<uuid>`), because the daemon has no terminal of its own. The host starts its terminal host on the first `pty` stream when `terminals` is allowed. The host remembers the `machine-exec::` keys each stream opened and sends `pty.kill` for them when that stream ends for any reason (controller exit or crash, dropped link, revoke), so a temporary terminal never outlives its controller; session terminals opened on the same stream kind are untouched. Without `--cwd` the command starts in the host user's home.
20. An `add --worktree-only` that arrives from a relay pairing (`from: "relay:…"`) sets `worktreeRoot: "projects"` on the host's task, so its worktree is cut at `~/.rove/projects/<repo>-<hash>/<slug>` instead of the host's usual worktree root. The root is listed in `managedWorktreeRootsFor`, so removal and slug allocation treat it like any managed worktree. SSH hubs and the host's own sessions are unaffected.
21. Each `machine exec` process opens its own relay connection (rule 11), about 0.5 s. A shared connection in the controller's daemon would remove that if command latency matters.
