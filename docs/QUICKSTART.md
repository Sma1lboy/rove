# Quick start

Run Claude Code, Codex, Copilot, and other coding agents side by side, each in its own git worktree and branch. You need git and a coding agent with an account. Rove calls the agent an **engine**. No agent yet? See [how to get one](ENGINES.md#if-you-have-no-agent-yet). No git? `rove doctor` prints the exact command for your system (on a Mac: `xcode-select --install`).

A **worktree** is a separate copy of your project on its own branch, so two agents do not overwrite each other's files.

## Desktop app

The easiest way to start. [Download the app](DESKTOP.md#download) for macOS, Windows or Linux. If Rove is not installed, click **Install Rove**. The first page then shows what is still missing. Click **Start your first session**, choose a folder, type what you want done, and click the arrow.

## In a browser

[Install Rove](#install), then run:

```bash
rove --web
```

Open the first link it prints. You get the same first page as in the desktop app ([Web client](WEB.md)).

The rest of this page uses the terminal.

## Install

### macOS / Linux

Installs [Bun](https://bun.sh) (≥ 1.3.11) if missing, then Rove:

```bash
curl -fsSL https://rove.run/install.sh | sh
export PATH="$HOME/.bun/bin:$PATH"
```

The script adds Rove to your shell's config (`~/.zshrc`, bash's `~/.bashrc` and login file, or fish's `config.fish`), says which file it wrote, and prints the line for the terminal you are in last. New terminals need nothing. To pin a version:

```bash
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

Check that `git` and your engine have a ✓. Before the first launch the daemon, PTY host and agent skill say `not started yet` or `not installed yet`; that is normal. Rove does not supply an account or subscription ([Engines](ENGINES.md)).

## First launch

Start Rove in the folder you want to work in. A git repository with at least one commit is best, because each session can then have its own worktree. In a plain folder, the agent changes your files directly.

```bash
cd your-repo
rove
```

The welcome dialog checks your engines, then offers shell completions (`↑`/`↓` select, `enter` confirm, `esc` close).

With no sessions yet, click **Start a session with a prompt** to create a worktree and launch your engine right away, or press `n` in the sidebar for the full **New session** page. That button shows only in a git repository with a commit and an agent ready; otherwise use `n`.

**Using Codex?** Open `/hooks` in the Codex pane and approve the Rove hook command so activity badges update.

<a id="your-first-task" />

## Your first session

1. Press `n` in the sidebar, or `ctrl+a` `n` from any pane, to open **New session**.
2. Click **Choose folder** and pick your repo or folder (**+ Open folder…** browses for it). Chips for its base branch and the engine sit below the message box. For a workspace already in the sidebar there is also a **Worktree** chip; leave it on **Worktree**.
3. Type a first message, for example `Create rove-onboarding-a.txt with one line in it`, and press `enter` or click **Create**. The session's engine tab opens.
4. Press `ctrl+a` `z` to open **Files**, click **Changes**, select the file, and press `d` to read what changed.
5. Press `ctrl+q` to go back to the sidebar. There, `r` renames the session and `enter` opens it again.

`ctrl+q` pressed in the sidebar itself quits the TUI; your sessions keep running.

![Rove's three panes: sessions on the left, the engine session in the middle, changed files on the right](assets/workspace.png)

Click any pane to focus it, and press `F1` for the shortcuts that apply there.

## Run a second session in parallel

Press `ctrl+a` `n` and create another session from the same workspace and base branch. It gets a separate worktree and branch, so its files never collide with the first session.

**Isolation boundary:** each **Worktree** session gets its own worktree. Extra tabs (for example **New shell** in the session's right-click menu, or `ctrl+a` `c`) and splits inside a session share that session's directory; directory sessions (`rove .`) run in place without a worktree.

## Detach and return

While an engine runs in another session, its sidebar mark spins, turns `●` when a turn finishes unread, and shows `!` when it needs you. Press `ctrl+a` `i` for the [Inbox](TUI-INBOX.md), or `F7` to jump to the next item.

Press `ctrl+q` twice to quit the TUI (once if the sidebar already has the focus). Quitting or dropping SSH only detaches: running engines keep working while the host stays awake. Run `rove` again to reattach ([Sessions](SESSIONS.md)).

<a id="install-the-agent-skill" />

## The agent skill

The Rove skill teaches your coding agents to spawn sessions, fan out attempts, and land winners. Rove installs it, and the hooks that show what an agent is doing, in every coding agent it finds ([what it writes and how to take it out](CONFIGURATION-INTEGRATIONS.md#what-rove-adds-to-your-engines)).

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

With the [agent skill](#install-the-agent-skill), ask your agent to run this loop for you.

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
- [iOS](IOS.md) and [Android](ANDROID.md): use Rove from your phone.
- [CLI reference](CLI.md) and [rove api](API.md): shell and scripting commands.
- [Configuration](CONFIGURATION.md): engines, themes, and notifications.
