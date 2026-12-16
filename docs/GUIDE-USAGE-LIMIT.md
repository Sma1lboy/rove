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

The sidebar footer shows the selected session's engine with its tightest usage window and reset time. Click it to see every account Rove can read, including Claude profiles and [Magpie](ENGINES.md#quota-across-accounts) pools.

## See token use and cost

Open the usage page and choose **Stats**. It reads the Claude Code, Codex, OpenCode, π and OMP logs on this computer and shows the last 42 days by local day: tokens split into new input, output, cache read and cache write, an estimated cost, active days, a daily heat map, and each engine's use per day. Tap a day to see its engines.

- **Cost is an estimate** at public list prices for the models Rove knows. Models without a price are listed as unpriced and left out of the total; they are not counted as free. An OpenCode message that records its own cost uses that cost.
- **Rove numbers** count engine sessions with at least one recorded turn, the time from start to end of each recorded turn (waits included, latest 10,000 turns), and pull requests linked to sessions still in Rove, once per repository and number.
- **Nothing leaves the computer.** The first read can take a few seconds on large logs; after that only new lines are read. The page is only served to a browser on the same computer, not through a tunnel or the relay.

## More

- [Resume and fork conversations](ENGINES-RESUME.md): which engines resume, fork and hand off, and where transcripts are stored.
- [Engines](ENGINES.md#automatic-handoff): the full rules for automatic handoff.
