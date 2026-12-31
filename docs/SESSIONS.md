# Sessions: what survives what

Quitting Rove only detaches: running engines keep working in the background while the host stays awake. A reboot or PTY-host crash ends child processes, restores their screens, and relaunches commands on attach.

**Sleep is not detach.** Putting the host machine to sleep pauses local engines and can drop network connections. Rove does not prevent host sleep.

**A restored screen is saved output, not a running process.** Review the engine's output before assuming an interrupted turn finished.

## What survives

| Action | Process | Scrollback | Sessions & worktrees | Transcripts |
|---|---|---|---|---|
| Quit TUI or drop SSH | Survives | Survives | Survives | Survives |
| `rove daemon restart` | Survives | Survives | Survives | Survives |
| Reboot or PTY-host crash | Relaunched on attach | Restored (up to 64 MB) | Survives | Survives |
| Close a tab | Tab killed | Tab ring dropped | Survives | Survives |
| Delete a session | All tabs killed | Rings dropped | Worktree removed, branch kept | Survives |
| Press `F5` | Active PTY replaced | Old ring dropped | Survives | Survives |
| `rove reset` | All sessions killed | All rings dropped | Kept unless `--hard` | Survives |

![The TUI detaches while the engine process, scrollback ring, and session list stay lit below](assets/detach-survives.png)

- **Deleting a managed session** removes its worktree (all repos for multi-repo sessions) and keeps the git branch; force-delete salvages uncommitted work under `refs/rove/salvage/`. Directory sessions (`rove .`) never remove files on disk.
- **`rove reset`** stops the daemon and PTY host and wipes frozen screens while keeping your session index, settings, worktrees, and transcripts.
- **`rove reset --hard` deletes your session index (`tasks.json`) and entire settings file (`~/.config/rove/state.json`)**, including saved workspaces, custom engines, theme, and language. Git worktrees and engine transcripts stay on disk ([CLI → reset](CLI-DAEMON.md#reset)).

If the PTY host stops answering while holding live sessions, Rove waits up to 15 seconds and refuses to kill it automatically. Inspect it with `rove api pty-list`, or run `rove reset` once you accept losing those sessions. Socket connect attempts time out after `ROVE_CONNECT_TIMEOUT_MS` (default `5000` ms).

## Three processes, three lifetimes

```mermaid
flowchart TB
  subgraph clients["Attach clients (disposable)"]
    tui["Rove (TUI / Web)"]
  end
  subgraph daemon["rove daemon (state)"]
    orch[Orchestrator]
    idx["tasks.json"]
  end
  subgraph host["rove pty-host (processes)"]
    p1["engine PTY: session A"]
    p2["engine PTY: session B"]
    ring["per-session scrollback ring"]
  end
  tui <-->|unix socket| daemon
  tui <-->|unix socket| host
  orch --- idx
  p1 --- ring
  p2 --- ring
```

- **Clients (TUI, web, desktop):** disposable viewports. Closing one only detaches.
- **Daemon:** holds your session index, worktree records, Inbox, and routines. It stays alive while any client, live PTY session, or enabled routine is active. Restart it any time with `rove daemon restart` without touching running engines.
- **PTY host:** owns every running engine and shell process plus its scrollback. It outlives daemon restarts (`rove doctor` shows its version) and exits on its own once zero live sessions remain. `rove reset` replaces it and ends every session; `rove pty-host handoff` replaces it without ending any (see below).

### Live handoff

`rove pty-host handoff` starts a new PTY host from the currently installed Rove and moves every running session to it. Engines keep running with the same pid, scrollback and terminal size; open clients see the old host's socket close and reattach to the new one. The TUI and the web client retry for up to three seconds and replay only the output they missed; a session is shown as exited only if the new host does not have the same child or cannot be reached in that window. On macOS and Linux the old host passes each terminal's master side to the new host when starting it, then sends the session state (screen ring, modes, title) over a private pipe, so no terminal output is written to disk.

- **Fails safe:** the old host keeps every terminal until the new host reports it is ready. If the new host fails to start, crashes, or does not answer (20 s), the old host ends it and carries on with the same sessions; output printed meanwhile is shown, and what you typed is delivered. A session that ends just as the handoff starts does not stop the others from moving.
- **All or none:** the new host checks that it received a separate terminal for every session before it takes over. A host from 0.9.345 or earlier that was itself started by a handoff can fail this check; its sessions then stay where they are, and only `rove reset` replaces it.
- **After the switch:** the new host owns the sessions. It is not the parent of the moved processes, so it detects their exit by end-of-file on the terminal or the pid disappearing, and reports the exit code as unknown.
- **Not supported:** Windows, and PTY hosts that cannot expose a raw terminal fd. The command answers `HANDOFF_UNSUPPORTED` and nothing changes; restarting the host there still ends live sessions and falls back to frozen screens. New sessions, and stopped ones still waiting to start again, are refused with `HANDOFF_IN_PROGRESS` during the few hundred milliseconds a handoff takes.

While running, the PTY host freezes session screens to disk (up to 64 MB restored newest-first on boot; frozen records expire after 14 days untouched). Each restored tab adds one Inbox notice until handled or superseded.

## Not supported

- **Process survival across reboot:** screens and transcripts restore, and commands relaunch on attach, but in-flight process memory is lost.
- **Direct remote TUI attach:** sockets are local only; run the TUI over SSH or use [Machines](MACHINES.md) / [Web client](WEB.md).
- **Missed-event replay:** reattaching resyncs from current state rather than replaying missed events.
- **Unsent drafts:** text you typed in a form stays when you press `esc`, click outside, switch sessions or a send fails, and goes once it is sent or you empty it. Each client keeps its own: a browser tab until you close it, the TUI in `~/.config/rove/drafts.json` on the machine it runs on.

## In this section

- [Detach, reattach and end](SESSIONS-DETACH.md)
- [Resume a conversation](SESSIONS-RESUME.md)

## See also

- [CLI → reset](CLI-DAEMON.md#reset)
- [Worktrees](WORKTREES.md)
- [Troubleshooting](TROUBLESHOOTING.md)
