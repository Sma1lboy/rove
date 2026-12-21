# When a coding agent hits its usage limit

When Claude Code or Codex hits its usage limit in the middle of a task, Rove can start another agent in the same worktree and branch and give it the previous agent's transcript, so the work continues without you re-explaining it.

## Switch by hand

In the tab that stopped, press `ctrl+a` `c` (TUI), or choose **Continue in another engine…** from the tab menu (web and desktop). Pick the engine to continue with.

- **A different engine** starts a fresh session and receives the old transcript path, so it can read what the last agent did and pick up from there.
- **The same engine** (for example a second Claude account) forks the conversation natively: Claude uses `--resume <id> --fork-session`, Codex uses `codex fork`.

The original conversation stays as it was. Avoid working in both at once, since they share the same files.

## Switch automatically

Automatic switching is off by default. Run `rove config` and list the engines to try, in order:

```json
"engineFallback": "codex:gpt-6.3-astra,claude:claude-sonnet-5-5,antigravity"
```

When a session hits its usage limit, Rove lets the current turn finish, starts the first available engine from the list in the same directory and branch, and sends you one notice. Your preferred engine is used again after its limit resets. Each engine in the list receives your last request, the recent conversation and the transcript path, so only list engines you trust with that content.

`rove api engine-list --status` shows which engines are installed.

## See how much quota is left

The sidebar footer shows the selected session's engine with its tightest usage window and reset time. Click it to see every account Rove can read, including Claude profiles and [Magpie](ENGINES-QUOTA.md) pools.

## See token use and cost

Click the quota bar, then **Open usage**. The page shows tokens per day and model, an estimated cost, and what each merged session cost you ([Token use and cost](ENGINES-USAGE.md)).

## More

- [Resume and fork conversations](ENGINES-RESUME.md): which engines resume, fork and hand off, and where transcripts are stored.
- [Automatic handoff](ENGINES-HANDOFF.md): when Rove switches, and when it does not.
