# Sessions, badges and the API

Audit session deletions, inspect crash recovery files, and fix stale activity badges or API refusals.

<a id="who-deleted-my-task" />

## Who deleted my session?

Every deletion logs `requested` followed by `removed` or `failed` in `~/.rove/daemon.log`:

```bash
grep task-deletion-audit ~/.rove/daemon.log
```

The `requested` line shows the session, branch, flags, and caller:

- `by=<taskId>::<tabId>`: another Rove session ran `rove api delete`.
- `spawnedBy=<taskId>::<tabId>`: which session originally created the session.
- `client=<n>`: daemon connection ID (for TUI, web bridge, or external CLI).

Web and mobile deletions also log to `rove --web` stderr with the device name and IP:

```text
[rove-bridge] 2026-11-01T02:13:06.414Z task.delete taskId=01M6… device=phone-1 from=203.0.113.7
```

Revoke an unrecognized device with `rove --web --revoke-device <name>`.

- **`salvaged` line:** forced deletion saved uncommitted work to `refs/rove/salvage/<branch>-<stamp>` with exact restore commands ([Recovering work](WORKTREES-REMOVE.md#recovering-work-a-force-delete-destroyed)).
- **Leftover directory:** if git deregistered the worktree but could not unlink the directory, remove the logged path manually ([Worktrees](WORKTREES-REMOVE.md#when-git-removes-the-worktree-but-not-its-directory)).
- **`failed` line:** the session stays in `deletion.phase = "error"`; fix the logged error (e.g., verify with `git -C <path> rev-parse --is-inside-work-tree`) and delete again.

## What terminal output does Rove persist after a crash?

Two bounded recovery stores live under `~/.rove/`:

- **`pty-exits.json`** keeps the latest 50 diagnostics and the latest 50 requested closes separately. Both appear in `sessionExits` in `rove api inspect`. Check `reason` for a bot update (`rove-update`), requested stop (`owner-stop`), replacement (`rove-replace`), external signal (`external-signal`), or failure (`engine-crash`). An unknown exit stays `unknown`. Requested closes keep no terminal text and survive a restart under `<key>#closed`. Abnormal exits keep up to 40 lines. Signals sent by the PTY host appear in `pty.log` under `[pty-signal]`.
- **`pty-sessions/`:** frozen metadata and scrollback rings for reboot/crash restore (deleted on tab close, session delete, or `rove reset`).

Both can contain visible terminal text. Protect `~/.rove/` like shell history and engine transcripts.

## Claude or Codex activity badges do not update

Rove installs global activity hooks on launch (`~/.claude/settings.json` for Claude Code, `~/.codex/hooks.json` for Codex).

1. Relaunch Rove to reinstall hooks.
2. In Codex, open `/hooks` and approve the Rove hook command.
3. Compare hook and PTY state with `rove api inspect --task-id <id>`.

`rove hook …` is read-only, exits 0, and ignores sessions outside tracked worktrees. (`rove hook setup` is deprecated and runs cleanup only.)

## One session's badge never moves, and its title never auto-fills

If all other sessions update but one worktree with spaces, underscores, or non-ASCII characters in its path stays silent, you are running a pre-0.8.198 build whose Claude transcript path encoding did not match Claude's.

Verify and upgrade:

```bash
rove --version    # 0.8.198+ required
rove update
rove daemon restart
```

No transcripts are lost; the updated daemon picks up existing Claude logs automatically.

## `rove api send` refuses with NO_ENGINE_TAB or ENGINE_NOT_RUNNING

`send` refuses rather than spawning a duplicate session or pasting prompts into a bare shell:

- **`NO_ENGINE_TAB`:** no live engine tab was found. Inspect live tabs and target one explicitly, or start a new conversation:

```bash
rove api pty-list
rove api send --task-id <id> --tab tab-N --prompt "..."
rove api add --parent <id> --no-worktree --prompt "..."
```

- **`ENGINE_NOT_RUNNING`:** the engine exited into its fallback shell. Replace it in place with `rove api send --tab tab-N --replace` or start a new conversation with `add --no-worktree`. A session that is still running its repo init script (`.rove/init.sh`) is not in this state: `send` waits for the engine and then delivers. If the wait runs out, the error says the session is still starting; send the same prompt again.

## `rove api update --branch` fails, but the branch was renamed anyway

If `git branch -m` fails with `fatal: no branch named '<old>'` while the worktree is already on `<new>`, the rename succeeded earlier (for example on a retried or concurrent call) and only the session record was stale.

Verify and update Rove (0.8.198+ reconciles this automatically):

```bash
git -C <worktree> branch --show-current
rove api get-task --task-id <id>
rove update
```

## A mod installs cleanly, but Rove never loads it

If `rove mod list` shows a mod enabled but the TUI ignores it, restart the daemon so it re-reads `mods.json` (fixed in 0.8.198+):

```bash
rove daemon restart
rove mod list
```
