# 0039: Rove Desktop carries Rove, and the newest Rove on a computer runs the daemon

Status: proposed (2026-12-30)

## Context

Rove Desktop is a window on `rove --web`. It looks for an installed `rove`, and without one its first screen downloads Bun and the npm package. Rove Desktop should become the usual way to get Rove, so one download has to be enough. Then a computer often has two copies, the app's and an npm install, and they must agree on who runs the daemon.

- `@sma1lboy/rove` is the CLI, the daemon, the bridge, the web client and the TUI in one package. It needs Bun.
- Each home has one daemon. Sessions run in the PTY host, so restarting the daemon does not end them.
- Before this ADR any `rove daemon restart` put its own version in place: one from 0.9.340 replaced a 0.9.400 daemon without a word.

Words: a **core** is the built package plus the Bun that runs it. The **store** is `~/.rove/core/`, where Desktop keeps the cores it brought. A **front end** is what a person looks at: Desktop, the TUI, `rove --web`. `rove api …` and hooks are one-shot commands.

## Decision

1. One package, one version, two ways to get it: npm and Rove Desktop. Desktop ships the same package from the same commit, with a Bun binary. On Windows it also carries `node.exe`, because the PTY host runs under Node there.
2. Desktop copies its core to `~/.rove/core/<version>/` and runs it from there, never from inside the app: the daemon, the PTY host and login services outlive the app and hold absolute paths. A version folder is written under a temporary name, renamed when whole, and never changed. It is deleted only when it is neither `current` nor the one before, no home names it, and no process runs from it.
3. The newest core runs the daemon. `isNewerSemver` is the one comparison; `compareSemver` ignores the prerelease part.
   - Each home remembers its core in `<home>/.rove/daemon.core`, written by the daemon when it starts.
   - A core is on disk only when the `package.json` beside its entry file still has its version. npm replaces a package in the same folder, so a path alone proves nothing.
   - With no daemon running, whoever starts one starts the newest core among its own, the store's and the remembered one.
   - A newer front end takes the daemon over once nothing is in flight, however long that takes. It decides again under the spawn lock, and puts the old core back when the new one does not answer within 20 seconds, or 60 when it is running but slow. When npm has replaced the old core in its folder there is none to put back, so the new one has to print its version before the old daemon is stopped.
   - A daemon whose core has been gone for a minute is taken over by the newest core that is left, also an older one: the user removed the newer one, and the daemon can no longer load its own files. The window says so.
   - An older front end runs on the daemon's core instead of its own. It hands over once, before it has read or written anything. A running bridge does it too when a newer daemon appears; an open terminal window waits for a restart, because its screen belongs to a person.
   - One-shot commands do neither. Nor does a core in a package runner's cache, or a front end started inside a session.
4. Nothing takes a running daemon down a version by accident. `rove daemon restart` from an older Rove starts the daemon's own core again; the client does it under the spawn lock, so the daemon needs no request for replacing itself. CLIs published before this rule cannot know it, so the daemon refuses their restart with an error name they already obey. A daemon blocked for more than two seconds cannot refuse. `rove daemon stop` is always obeyed.
5. Going back is `rove update <version>`, or `rove daemon restart --force` from an older Rove that is already installed. The update will also write `<home>/.rove/hold`, and while that file exists nobody takes the daemon over and Desktop does not update itself. `rove update` without a version ends it.
6. A daemon started from a source checkout reports `dev: true`. Nobody takes it over and nobody follows it, unless its files are gone.
7. Desktop starts the daemon and the PTY host so that they survive the app being moved or deleted. Today on macOS they do not: about a second after such an app quits, both are terminated and the sessions with them. The cause has no name yet.

## Rejected

- **A separate `rove-daemon` package.** The CLI, the daemon and the web client change together in most pull requests, and two versions make a matrix of pairs. The trouble was never the packaging: two installs did not know about each other.
- **One compiled binary.** The package loads files at run time that a compiled binary does not carry the same way, and nothing published is tested in that form.
- **An app that runs the installer by itself.** It still needs the network and npm on the first launch.
- **Each front end on its own core.** Two versions then take turns owning the daemon.

## Consequences

The macOS download grows from about 125 MB to 183 MB, and each kept version takes about 111 MB per user. Every stable release needs three Desktop builds. A Bun fix reaches Desktop users only with a Desktop release. The PTY host keeps the core it started with until `rove reset`, a handoff or a reboot.

Not decided: whether bare `rove` opens the TUI or the window, what rove.run leads with, and Windows signing.
