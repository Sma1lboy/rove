# Custom engines, Claude plugin and per-repo init

Register custom engine CLIs, switch between settings hooks and the Claude Code plugin, or commit per-repo worktree scripts under `.rove/`.

## Custom engines

Built-in engines are `claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, and `omp` (plus 20 shipped contrib engines detected on `PATH`). Add any other CLI in **Settings → Engines → + Add engine** or in `state.json`:

```json
{
  "customEngineIds": ["aider"],
  "engineCommand.aider": "aider --model sonnet",
  "engineName.aider": "Aider",
  "engineProtocol.aider": "claude"
}
```

Use lowercase slugs (`a-z`, `0-9`, `-`, `_`) for ids. Set `engineProtocol.<id>` to a built-in engine id (`claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, `omp`) or `"acp"` to borrow its transcript, trust, and activity adapter; omit it for generic launch-only mode. See [Engines](./ENGINES.md).

## What Rove adds to your engines

When Rove starts, it puts two things into every engine it finds that is switched on: its hooks, which report what the agent is doing, and the Rove skill, which teaches the agent `rove api`. It looks again every 30 seconds for an engine you installed meanwhile, and a new version of Rove updates both.

- **Your settings stay yours.** Rove adds and changes only its own entries. It leaves a file it cannot read alone; the engine then shows **Rove not set up** in **Settings → Engines**, with the file to fix and **Try again**.
- **Take it out:** open the engine in **Settings → Engines** and choose **Take Rove out**. Deleting the entries or the skill folder by hand works too. Rove remembers and does not put them back; **Set up Rove here** or `rove skill install` does.
- **Take it out everywhere:** **Take Rove out of all agents**, below the engine list in **Settings → Engines**, or `rove hook cleanup --all`. Rove then sets up no engine by itself, also none it finds later, until you set one up again or press **Set up Rove in all agents** in the same place. Do this before you uninstall Rove: uninstalling does not remove the hooks and the skill.
- **Another settings folder:** Rove sets up the folder its background service sees, for example the `CLAUDE_CONFIG_DIR` it was started with. A [profile](ENGINES-PROFILES.md) copies the hooks and shares the skill when its first session starts.
- **Another computer:** the Rove there sets up the engines there.

## Claude Code plugin

Use either Rove's default settings hooks or the Claude Code plugin, not both:

- **Default:** Rove writes activity hooks into `~/.claude/settings.json` (or `<CLAUDE_CONFIG_DIR>/settings.json`) and the skill into `skills/rove` beside it.
- **Claude Code plugin:** Bundles hooks and skill together with no `PATH` dependency:

```text
/plugin marketplace add Sma1lboy/rove
/plugin install rove@rove
```

If you used Rove before installing the plugin, remove the duplicate settings hooks once:

```bash
rove hook cleanup
```

Also delete any older `~/.claude/skills/rove` copy so only the plugin's skill remains. Disabling the plugin automatically restores settings-managed hooks within a minute.

## Per-repo init

**`.rove/init.sh` runs automatically under your account when you create a worktree in that repository.** Inspect it before opening an untrusted repo.

Commit these optional files under `<repo>/.rove/` (they override `rove repo set`):

- **`.rove/init.sh`:** Runs once in each new worktree before the engine starts (for example `bun install`). A worktree created again at a path an earlier one used is a new worktree, so the script runs again there.
- **`.rove/init-prompt.md`:** Sent as the engine's first message (must be non-empty).
- **`.rove/teardown.sh`:** Best-effort cleanup (60-second limit) run right before Rove removes a worktree.
- **`.rove/branch-prefix`:** One line prepended to every branch name Rove derives in this repo (for example `jc/`); see [Worktrees](./WORKTREES.md).
- **`.rove/pr-instructions.md`:** Prompt template for **Ask the engine for a PR** in the iPhone app (`{{branch}}`, `{{targetBranch}}`, `{{dirtyCountSentence}}`, `{{upstreamSentence}}`).
