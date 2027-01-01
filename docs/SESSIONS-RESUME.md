# Resume a conversation

Engine transcripts live in the engine's own files and outlive every Rove process, including reboots.

![A restored tab keeps its engine transcript on disk, resuming the same engine with its session ID or handing the brief to another engine](assets/sessions/session-resume.svg)

- **Automatic resume:** Claude, Pi, OMP, Gemini, and Vibe pin their conversation ID up front; Codex, Kimi, and other resumable engines are discovered and reopened with each engine's resume verb ([Resume and handoff](ENGINES-RESUME.md)). Copilot and custom engines relaunch fresh. A dead resumable tab gets one automatic resume attempt on attach.
- **Manual resume:** open the engine's own picker (such as `/resume` in Claude Code) inside a fresh tab, or read a tab's recorded `sessionId` with `rove api get-task --task-id <id>`.
- **Headless revival:** a frozen tab refuses normal `send` with `TAB_RESTORED` until you explicitly pass `--respawn`:

```bash
rove api send --task-id <id> --tab tab-1 --respawn --prompt "Continue from where you left off."
```

- **Idle engines put away to save memory:** off unless `engine.idleEvictAbove` is set. Once more engines than that run, Rove stops the ones unused for longest. A finished turn nobody has read yet counts as idle, and its unread mark and Inbox item stay. Opening the session or sending to it resumes the same conversation (`send --tab` needs no `--respawn`). It is not shown as ended or interrupted.
  - **Quiet time** (`engine.idleEvictAfterMinutes`) counts from the last output, the last input, or the last time someone had the terminal open. A daemon restart does not reset it.
  - **Never stopped:** a session that is working, asking, failed, out of quota, or holding a queued prompt; one that owes a report or whose worker is busy; one with a background command, a timer or a cron job; one somebody has open; pinned sessions; bots, routines and auto-fix CI; and any conversation the engine cannot resume.
  - **Also left alone, because a restart would change or lose it:** text typed in the input box but not sent, or a screen Rove cannot read; `/model`, `/effort`, `/fast`, `/add-dir` or `/cd` used inside the session; a permission mode other than the one it started in; and a session with no model of its own, which would come back on whatever the default is by then.
  - **Claude Code only for now:** Rove cannot list the background commands of other engines, so it leaves them running.
  - When it stays over the limit, `daemon.log` says why under `idle-evict`, at most every 10 minutes.
- **Restart bursts:** after a PTY host restart, frozen tabs start a few at a time (`pty.restoreConcurrency`, spaced `pty.restoreStaggerMs` apart). The tab you are looking at goes first.
- **Interrupted turns:** when an engine dies or the machine goes down mid-turn, Rove continues the session by itself. About ten seconds later it reopens the tab with its own conversation and sends one message, three sessions at a time: the one you are looking at first, then the most recently active. Sessions that were resting are left as they were, with no Inbox item and no red dot; they reopen when you open them or send to them.
  - **Left for you, with the reason above the composer and in the Inbox:** a session that was waiting for your answer (it stays under Decisions); one interrupted again within ten minutes of being continued, before the turn it went on with has ended; every session once the machine or the terminal host goes down for the third time in half an hour; one whose original conversation cannot be reopened; and one whose engine opens on a menu, such as login, folder trust or an update. Nothing is typed into a menu: the session says which option is highlighted, so answer it in the terminal and press **Continue**.
  - **During the wait:** **Not yet** keeps a session for you, and **Continue now** skips the wait.
  - **Off:** turn off **Continue interrupted sessions automatically** in Settings → General (`sessions.autoContinue`). Then each session shows **Continue** and **Dismiss**, the Inbox offers **Continue all**, and every session restored after a restart is listed in the Inbox again.
  - **A message a bot had not read:** a message that reached a bot while it was working (from another session, a connector or `rove api send`) stays on disk until its engine says it has read it. If the engine dies first, the reopened engine gets it once, whether Rove or you continue the session; one the engine had read is not sent again.
  - Continue only reopens the original conversation, never a new one, and sends one message however many browsers press it. That message, and the one sent after a usage limit, starts with `[ROVE CONTINUE]`, so the chat shows it as Rove's row (**Rove told it to continue**) and not as a message from you. A turn you stopped, a clean quit, and an archived or deleted session are not continued; a session waiting for its usage limit follows the next rule. Headless: `rove api interrupted-list`, `interrupted-resume` and `interrupted-dismiss`. This needs an engine that reports its turns through Rove's hooks.
- **Usage limits:** a session that waits for its usage limit goes on when the limit resets, also when its engine is gone by then: Rove reopens the conversation and sends one message. It does not reopen a session you quit, closed, archived or marked done. If Rove cannot reopen it, or was restarted while sending, it sends nothing more, and the session shows **Continue** and **Dismiss** and stays in the Inbox.
- **Reopen without sending:** run `rove api tab-revive --task-id <id> --tab tab-1` (or click **Reopen session** in the web client). When an engine exited to its fallback shell, click **Retry** (or pass `--restart-exited`).

## Continue in another engine

Move a conversation to a different engine in the same directory using **Continue in another engine** (shown in tab menus, on exited-engine notices, and on the rate-limit banner):

On Web and Desktop, choose the destination engine and review the editable first message. For a live session you can pick a suggested model when available. Replacement uses the destination engine's default. The review shows up to 8,000 characters of recent conversation (up to 1,500 per turn) and the last request (up to 4,000), or the end of the selected terminal when history is unavailable. These are excerpt limits. The actual model context window depends on the engine.

Remove sensitive text before sending. The destination shares the working directory. Rove omits the transcript link and sends your edited message with any attachments, without regenerating the brief. If preview fails, retry or type your own. Closing the form keeps your text for next time. In the browser, **Cancel** drops it and offers **Restore**. A failed send keeps it open. Check for a newly created session before retrying.

- **Live engine:** opens the new engine as a child session sharing the same worktree so both run side by side.
- **Dead engine:** replaces the tab in place with a fresh conversation seeded with the handoff brief, keeping the old transcript untouched on disk. Headless equivalent:

```bash
rove api send --tab tab-1 --replace --command codex --effort high
```
