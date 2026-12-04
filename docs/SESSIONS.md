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

![The TUI detaches while the engine process, scrollback ring, and task list stay lit below](assets/detach-survives.png)

- **Deleting a managed session** removes its worktree (all repos for multi-repo sessions) and keeps the git branch; force-delete salvages uncommitted work under `refs/rove/salvage/`. Directory sessions (`rove .`) never remove files on disk.
- **`rove reset`** stops the daemon and PTY host and wipes frozen screens while keeping your session index, settings, worktrees, and transcripts.
- **`rove reset --hard` deletes your session index (`tasks.json`) and entire settings file (`~/.config/rove/state.json`)**, including saved workspaces, custom engines, theme, and language. Git worktrees and engine transcripts stay on disk ([CLI → reset](CLI.md#reset)).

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
- **PTY host:** owns every running engine and shell process plus its scrollback. It outlives daemon restarts (`rove doctor` shows its version; only `rove reset` replaces it) and exits on its own once zero live sessions remain.

While running, the PTY host freezes session screens to disk (up to 64 MB restored newest-first on boot; frozen records expire after 14 days untouched). Each restored tab adds one Inbox notice until opened or cleared.

## Detaching and reattaching

There is no separate detach command. Pressing `ctrl+q` twice, closing your terminal, or losing SSH detaches while engines keep running. Run `rove` again to reattach.

Multiple clients can attach at once: terminal output mirrors to all of them, while focus, scroll position, and unsent drafts stay local to each client. On resize, the last attach wins.

## What ends a session

- **Exiting the engine CLI** drops that tab back to its login shell with the same PTY and scrollback intact.
- **Exiting the shell** closes an extra tab. If it was the session's only tab, Rove opens a fresh engine tab so you still have a working slot.
- **Closing a tab** kills its PTY and drops its frozen screen. Closing the last tab leaves the session with zero tabs; press `enter` or `ctrl+t` to reopen one.
- **Deleting a session** kills all its tabs and removes the session record.
- **`F5`** confirms, kills, and replaces only the active terminal PTY.

## Tabs and splits

Rove saves each session's tab list, split tree, and custom tab names across restarts. Creating a split (`ctrl+\` or `ctrl+=`) starts a login shell in the same worktree; only the original leaf runs the engine unless you start another one yourself.

## Notifications while detached

The daemon records completions, failures, rate limits, and permission prompts in the Inbox even when no client is open. Terminal notifications (OSC 9) only fire while a TUI or active SSH terminal is attached.

## Scrollback

- **Reattach replay:** the PTY host keeps ~512 KiB of recent output per session in memory and freezes snapshots periodically (at most 60 seconds behind on a sudden crash).
- **Scrollback depth:** configure `terminal.scrollbackRows` in **Settings → General → Terminal** (default `1000` rows; applies to new terminals).
- **Crash diagnostics:** the newest 50 abnormal PTY or engine exits (last 40 plain-text lines each) are saved in `~/.rove/pty-exits.json`.

## Resuming a conversation

Engine transcripts live in the engine's own files and outlive every Rove process, including reboots.

- **Automatic resume:** Claude pins its conversation ID up front; Codex and Kimi are discovered and reopened with each engine's resume verb. Copilot and custom engines relaunch fresh. A dead resumable tab gets one automatic resume attempt on attach.
- **Manual resume:** open the engine's own picker (such as `/resume` in Claude Code) inside a fresh tab, or read a tab's recorded `sessionId` with `rove api get-task --task-id <id>`.
- **Headless revival:** a frozen tab refuses normal `send` with `TAB_RESTORED` until you explicitly pass `--respawn`:

```bash
rove api send --task-id <id> --tab tab-1 --respawn --prompt "Continue from where you left off."
```

- **Reopen without sending:** run `rove api tab-revive --task-id <id> --tab tab-1` (or click **Reopen session** in the web client). When an engine exited to its fallback shell, click **Retry** (or pass `--restart-exited`).

### Continue in another engine

Move a conversation to a different engine in the same directory using **Continue in another engine** (shown in tab menus, on exited-engine notices, and on the rate-limit banner):

- **Live engine:** opens the new engine as a child session sharing the same worktree so both run side by side.
- **Dead engine:** replaces the tab in place with a fresh conversation seeded with the handoff brief, keeping the old transcript untouched on disk. Headless equivalent:

```bash
rove api send --tab tab-1 --replace --command codex
```

## Not supported

- **Process survival across reboot:** screens and transcripts restore, and commands relaunch on attach, but in-flight process memory is lost.
- **Direct remote TUI attach:** sockets are local only; run the TUI over SSH or use [Machines](MACHINES.md) / [Web client](WEB.md).
- **Missed-event replay:** reattaching resyncs from current state rather than replaying missed events.
- **Unsent drafts:** typed drafts live only in the local client.

## See also

- [CLI → reset](CLI.md#reset)
- [Worktrees](WORKTREES.md)
- [Troubleshooting](TROUBLESHOOTING.md)
