# Resume a conversation

Engine transcripts live in the engine's own files and outlive every Rove process, including reboots.

![A restored tab keeps its engine transcript on disk, resuming the same engine with its session ID or handing the brief to another engine](assets/sessions/session-resume.svg)

- **Automatic resume:** Claude pins its conversation ID up front; Codex and Kimi are discovered and reopened with each engine's resume verb. Copilot and custom engines relaunch fresh. A dead resumable tab gets one automatic resume attempt on attach.
- **Manual resume:** open the engine's own picker (such as `/resume` in Claude Code) inside a fresh tab, or read a tab's recorded `sessionId` with `rove api get-task --task-id <id>`.
- **Headless revival:** a frozen tab refuses normal `send` with `TAB_RESTORED` until you explicitly pass `--respawn`:

```bash
rove api send --task-id <id> --tab tab-1 --respawn --prompt "Continue from where you left off."
```

- **Idle engines put away to save memory:** with `engine.idleEvictAbove` set, Rove freezes and stops the least recently active engines once more than that many run. It only picks a tab nobody has open, idle past `engine.idleEvictAfterMinutes`, with no pending delivery or routine, not pinned, and resumable by its engine. Opening the tab or `send --tab` (no `--respawn` needed) resumes it.
- **Restart bursts:** after a PTY host restart, frozen tabs start a few at a time (`pty.restoreConcurrency`, spaced `pty.restoreStaggerMs` apart). The tab you are looking at goes first.
- **Reopen without sending:** run `rove api tab-revive --task-id <id> --tab tab-1` (or click **Reopen session** in the web client). When an engine exited to its fallback shell, click **Retry** (or pass `--restart-exited`).

## Continue in another engine

Move a conversation to a different engine in the same directory using **Continue in another engine** (shown in tab menus, on exited-engine notices, and on the rate-limit banner):

- **Live engine:** opens the new engine as a child session sharing the same worktree so both run side by side.
- **Dead engine:** replaces the tab in place with a fresh conversation seeded with the handoff brief, keeping the old transcript untouched on disk. Headless equivalent:

```bash
rove api send --tab tab-1 --replace --command codex
```
