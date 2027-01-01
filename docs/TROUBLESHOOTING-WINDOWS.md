# Windows

Fixes for Windows runtime prerequisites, DLL locks during updates, screen repaints, and engine probing.

## Windows opens Rove, but engine and terminal tabs never start

Windows requires three runtimes: **Bun ≥ 1.3.11** (CLI/TUI), **Node.js** (Windows PTY host), and **Git for Windows** with Git Bash (shell for engines and `rove update`; WSL `bash.exe` is not used).

Verify all three:

```powershell
rove doctor
where.exe node
where.exe git
```

Install what is missing, then start Rove again:

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

Rove finds Git Bash in `Program Files`, in `%LOCALAPPDATA%\Programs`, in Scoop's folder, and next to the `git` on `PATH`. If `SHELL` points to an MSYS path like `/usr/bin/bash`, point it to a real Windows path such as `C:\Program Files\Git\bin\bash.exe`.

Remote-workspace `--password` auth is macOS-only; on Windows use `--key` or `ssh-agent`.

## Windows: `rove update` fails with `EBUSY` on `opentui.dll`

Windows cannot delete a DLL mapped by a running Rove process (`opentui.dll` or `conpty.node`), which can block npm updates.

Quit the TUI, stop the daemon, and retry (running engine sessions survive in the PTY host):

```powershell
rove daemon stop
rove update
```

## Every command on a Windows machine ends with `Connection reset by … port 22`

The machine is online and open connections keep working, but each new SSH connection is dropped while signing in. Windows locks an account after 10 wrong passwords by default, and a locked account cannot sign in with a key either. Check on that computer, in an elevated PowerShell:

```powershell
net user <name>    # "Account active: Locked"
Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 3
```

It unlocks by itself after 10 minutes by default. To find what typed the passwords, read the caller process in the Security log's 4625 events.

**Chrome or Edge is a common cause.** Since version 153 it tries an empty Windows password when it starts with a new `--user-data-dir` ([Chromium 562403601](https://issues.chromium.org/issues/562403601)), so scripts that take screenshots can lock the account. Before the first start, put a file named `Local State` in that folder:

```json
{"password_manager":{"os_password_blank":false,"os_password_last_changed":"9223372036854775807"}}
```

If the message also says `kex_exchange_identification`, Windows had too many connections opening at once. Rove tries those again by itself.

## The Windows screen looks scrambled, and stays that way

Press `ctrl+a` `r` to force a full screen repaint after a terminal reflow or external output. No session or tab state is changed.

Rove starts opaque on Windows to avoid acrylic/wallpaper bleed. Enable transparency in **Settings → General** or set `transparentBackground: true` in `state.json` if wanted.

## Windows: `engineAlive` and `liveVendor` come back as `unknown`

Live engine detection on Windows requires **Windows PowerShell** (`powershell.exe`). It also asks Windows which console each process belongs to, which works when the daemon was started over SSH and the session on the desktop. Where Bun cannot make that call, it uses `node-pty`'s `conpty_console_list` addon, which only sees sessions of the same Windows logon. When one tab cannot be read, only that tab is unknown, and `rove api send` to it refuses with `ENGINE_PROBE_FAILED` rather than guessing.

Verify both and inspect the session:

```powershell
where.exe powershell
rove api inspect --task-id <id>
```

PowerShell startup takes ~0.5 s per probe, so sidebar badges on Windows may lag by ~1 second.
