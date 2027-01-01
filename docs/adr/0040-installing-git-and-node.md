# 0040: How Rove installs git and Node.js on a new computer

Status: accepted (2027-01-01)

## Context

A new user often has no git. On Windows nothing in Rove works without Git for Windows, because engines, terminal tabs and agent installers run in its bash, and the PTY host needs Node.js.

## Decision

- `gitInstall()` is the one place that knows this computer's command. `rove doctor`, the terminal, error texts and the first page all read it. `/etc/os-release` picks the package manager, because Fedora can have `apt` and Debian can have `dnf`.
- Rove runs a command only when it built that command itself. A page names `git` or `node`, nothing else.
- Rove never asks for a password. When `sudo` wants one, the command runs in a terminal tab and the person types it there.
- `apt-get update` and `install` are joined with `;`, so one broken extra repository does not stop the install. Arch gets `-S`, and `-Syu` only when it never synced, because `-Sy` alone can leave a broken system.
- NixOS and immutable systems are only told what to do.
- On Windows Rove downloads one pinned version of each, checks its SHA-256, and installs it itself:
  - **Git**: its own silent installer, started with `__COMPAT_LAYER=RunAsInvoker`. It then installs for this user, in `%LOCALAPPDATA%\Programs\Git`, without an administrator question. When Rove already runs as administrator it installs for everyone.
  - **Node.js**: the zip, unpacked to `%LOCALAPPDATA%\Programs\nodejs`. Its installer always wants an administrator. A folder already there without a working Node.js is moved aside to `nodejs-old-<time>`, never deleted. Only Rove has this folder on its `PATH`.
- The folders where these programs land are on Rove's `PATH` from the start, before they exist. So the running daemon, bridge and tabs find a program the moment it is there.
- Ask for a program with `whichNow`, never `Bun.which(name)`: that one searches the `PATH` the process started with.
- A synchronous git call, or `Bun.spawn`, gets `env: process.env`. Without it Bun 1.3 on Windows, and `Bun.spawn` everywhere, also search the `PATH` from the start (`git-calls-pass-env.test.ts`).
- An installer does not inherit `PSModulePath`. When Rove was started from PowerShell 7, Windows PowerShell finds the wrong modules there and the agents' installers fail.

## Rejected

- **winget for the press.** Its Git package is the same installer for "user" and "machine", so `--scope user` does not prevent the administrator question. It is missing on Windows Server and LTSC. It stays the command we show.
- **The newest version instead of a pinned one.** Then there is no checksum known in advance.

## Consequences

The pinned versions in `windows-tools.ts` need an update now and then. The download does not use a proxy that is set only in Windows' own settings; then it fails and the page shows the `winget` command.
