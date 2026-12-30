# Resume and fork conversations

Reopen an engine's native conversation history on restart, fork it natively, or hand the transcript off to a different engine.

![Continuing a conversation in the same worktree forks history natively on Claude, Codex, and Pi or hands the transcript path to a different engine](assets/sessions/engine-fork-handoff.svg)

## Resuming and forking

**Resume:** restarting a tab reopens the same conversation on `claude`, `codex`, `kimi`, `pi`, `omp`, `acp`, `antigravity`, `cursor`, `droid`, `amp`, `devin`, `qodercli`, `qwen`, `codebuddy`, `vibe`, `crush`, `dcode`, and `gemini` engines. `copilot`, `bob`, and generic custom engines launch fresh. Tabs that never sent a message start fresh.

Some engines take a session id at launch. The rest (`codex`, `antigravity`, `cursor` among them) pick their own, so Rove reads it back from the engine's saved conversations for the worktree. When a tab is reopened before that happened, Rove resumes the newest conversation saved for the worktree, and only when no other session shares that directory.

On OMP and Pi, the main agent owns the tab's conversation and activity. If an older version saved an OMP subagent's ID, Rove checks the nested transcripts in that worktree when reopening the tab. It follows the parent links only when they identify one main conversation. A fork you made yourself counts as its own conversation.

**Continue in a new tab:** press `ctrl+a` `c` (TUI) or choose **Continue in another engine…** from the tab or session menu (web/desktop) to branch in the same worktree.

- **Same engine (native fork):**

| Engine | Native fork | Behavior |
|---|---|---|
| `claude` | Yes | `--resume <src> --fork-session` |
| `codex` | Yes | `codex fork <src>` |
| `pi` | Yes | `--fork <src>` |
| `droid` | Yes | `--fork <src>` |
| `qodercli`, `codebuddy` | Yes | `--resume <src> --fork-session` |
| `omp`, `copilot`, `kimi` | No | Fresh session with transcript handoff |
| Custom | Depends | Forks if using a built-in protocol; else refused |

- **Different engine (handoff):** starts a fresh session on the new engine and passes the old transcript path (or recent turns for Bob, or terminal tail in web/desktop for custom engines) so it can pick up where the last engine stopped. Useful when hitting a rate limit mid-task.

## Where conversations are stored

Engines own their transcripts; Rove only reads them, so history survives crashes, `rove reset`, and reboots.

| Engine | Transcript location |
|---|---|
| `claude` | `~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl` |
| `codex` | `~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-*.jsonl` |
| `copilot` | `~/.copilot/session-state/<id>/events.jsonl` |
| `kimi` | `~/.kimi-code/session_index.jsonl` → `wire.jsonl` |
| `bob` | `~/.bob/db/bob.db` (SQLite) |
| `pi`, `omp` | `<agent-dir>/sessions/<encoded-cwd>/*.jsonl` |
| `antigravity` | `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript.jsonl` (`transcript_full.jsonl` beside it when present) |
| `acp` | `~/.rove/acp-sessions/<encoded-cwd>/<sessionId>.jsonl` |
