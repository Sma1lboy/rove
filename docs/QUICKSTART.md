# Quick start

Run Claude Code, Codex, Copilot, and other coding agents side by side in one terminal, each in its own git worktree and branch. You need git and at least one supported engine CLI on your `PATH` ([Engines](ENGINES.md)).

## Install

### macOS / Linux

Installs [Bun](https://bun.sh) (≥ 1.3.11) if missing, then Rove:

```bash
curl -fsSL https://rove.run/install.sh | sh

# pin a version
curl -fsSL https://rove.run/install.sh | sh -s -- <version>
```

Or install with a package manager:

```bash
npm install -g @sma1lboy/rove   # offers to install Bun on first launch
bun install -g @sma1lboy/rove
npx @sma1lboy/rove              # try without installing
```

### Windows and WSL

- **Windows (PowerShell):** install [Node.js](https://nodejs.org) and Git for Windows (including Git Bash), restart your terminal, then run `npm install -g @sma1lboy/rove`.
- **WSL:** follow the Linux steps inside WSL, and install git and your engine CLI inside WSL too.

Set `ROVE_BUN=/path/to/bun` if Bun is outside `PATH`, or `ROVE_NO_BUN_BOOTSTRAP=1` in CI to skip interactive Bun install.

## Check your engine

Install and sign in to at least one engine CLI, then run:

```bash
rove doctor
```

Confirm git and your engine pass. Rove does not supply an account or subscription ([Engines](ENGINES.md)).

## First launch

Start Rove inside a git repository with at least one commit:

```bash
cd your-repo
rove
```

The welcome dialog checks your engines and offers shell completions and the agent skill (`j`/`k` move, `enter` confirm, `esc` skip).

With no sessions yet, click **Start a session with a prompt** to create a worktree and launch your engine right away, or press `n` for the full **New session** page.

**Using Codex?** Open `/hooks` in the Codex pane and approve the Rove hook command so activity badges update.

<a id="your-first-task" />

## Your first session

1. Press `ctrl+q` to focus the sidebar, then `n`. Pick your repo, base branch, and engine, keeping **a new session worktree**.
2. Press `r` on the new row to rename it, then `enter` to open its engine tab.
3. Ask the engine to create a test file (for example `rove-onboarding-a.txt`).
4. Press `ctrl+a` `z` to open **Files**, select the changed file, and press `d` to read its diff.

![Rove's three panes: sessions on the left, the engine session in the middle, changed files on the right](assets/workspace.png)

Click any pane to focus it, and press `F1` for the shortcuts that apply there.

## Run a second session in parallel

Press `ctrl+q`, then `n`, and create another managed session from the same base branch. It gets a separate worktree and branch, so its files never collide with the first session.

**Isolation boundary:** each managed session gets its own worktree. Extra tabs (for example **New shell** or `ctrl+a` `c`) and splits inside a session share that session's directory; directory sessions (`rove .`) run in place without a worktree.

## Detach and return

While an engine runs in another session, its sidebar mark spins, turns `●` when a turn finishes unread, and shows `!` when it needs you. Press `ctrl+a` `i` for the [Inbox](TUI-INBOX.md), or `F7` to jump to the next item.

Press `ctrl+q` twice to quit the TUI. Quitting or dropping SSH only detaches: running engines keep working while the host stays awake. Run `rove` again to reattach ([Sessions](SESSIONS.md)).

<a id="install-the-agent-skill" />

## Install the agent skill

The Rove skill teaches your coding agents to spawn sessions, fan out attempts, and land winners. Install it from the welcome dialog, **Settings → Engines**, or a shell:

```bash
rove skill install
```

Claude Code users can install the plugin instead (includes skill and hooks):

```text
/plugin marketplace add Sma1lboy/rove
/plugin install rove@rove
```

If you used Rove before installing the plugin, run `rove hook cleanup` once ([Claude Code plugin](CONFIGURATION-INTEGRATIONS.md#claude-code-plugin)).

## Fan out parallel attempts

Send one prompt to multiple engines at once, each in its own worktree:

![One prompt fans out to three sessions, each with its own worktree, engine session, and branch](assets/fan-out.png)

```bash
rove api add --repo "$PWD" \
  --agents claude:2,codex:2 \
  --prompt "Try independent approaches to simplify the auth flow."
```

Compare results and merge the winner:

```bash
rove api collect --task-ids a,b,c      # read-only comparison
rove api land --task-id a              # merge the winning branch
```

With the [agent skill](#install-the-agent-skill) installed, ask your agent to run this loop for you.

## If something's wrong

```bash
rove doctor            # check daemon, engines, git
rove doctor --report   # bundle diagnostics for a bug report
```

More fixes: [Troubleshooting](TROUBLESHOOTING.md).

## Design preview

<video controls playsInline preload="metadata" poster="assets/launch-film.jpg" style={{ width: "100%" }}>
  <source src="assets/launch-film.mp4" type="video/mp4" />
  Your browser cannot play this video. [Download the MP4](assets/launch-film.mp4).
</video>

*Concept preview (50 s). Some UI elements shown are not shipped yet.*

## Next steps

- [Concepts](CONCEPTS.md): workspaces, sessions, and worktrees.
- [The TUI](TUI.md): sidebar marks, Inbox, diff review, and pages.
- [Desktop](DESKTOP.md), [Web](WEB.md), [iOS](IOS.md), and [Android](ANDROID.md): other clients.
- [CLI reference](CLI.md) and [rove api](API.md): shell and scripting commands.
- [Configuration](CONFIGURATION.md): engines, themes, and notifications.
