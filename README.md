# Rove: one workspace for every coding agent

<p align="center">
  <img src="docs/assets/brand/banner-hero.jpg" alt="Rove: one workspace for every coding agent. One agent splits a job and hands the parts to Claude Code, Codex, Antigravity and others, all in your terminal. Works with Claude Code, Codex, Antigravity, Copilot, Amp, Cursor, Kimi and more." />
</p>

Rove is an agentic development environment (ADE) for your terminal. [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex), [Copilot](https://github.com/github/copilot-cli) and [a dozen more](./docs/ENGINES.md) work side by side in one window, each session in its own git worktree and branch, and they keep running when you disconnect.

<p align="center">
  <a href="https://www.npmjs.com/package/@sma1lboy/rove"><img src="https://img.shields.io/npm/v/%40sma1lboy%2Frove?style=flat-square&label=npm&color=c96442" alt="npm version" /></a>
  <a href="https://github.com/Sma1lboy/rove/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Sma1lboy/rove/ci.yml?branch=main&style=flat-square" alt="build" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license" /></a>
</p>

<p align="center">
  <a href="https://docs.rove.run"><strong>Documentation</strong></a> ·
  <a href="https://docs.rove.run/rove/quick-start">Quick start</a> ·
  <a href="https://docs.rove.run/rove/concepts">Concepts</a> ·
  <a href="https://docs.rove.run/rove/cli">CLI</a> ·
  <a href="https://docs.rove.run/rove/api">Agent API</a> ·
  <a href="https://rove.run">Website</a>
</p>

<p align="center">
  <img src="docs/assets/demo-landing.gif" alt="A tour of Rove in ten short scenes. A bot hands work to Claude Code and Codex, an app runs in a live preview, a session moves to Codex when Claude runs out of usage, agents run on a remote machine and in a sandbox, a bot answers messages from a phone, an agent builds a mod and a new theme, a routine runs on schedule, one agent reviews another's fix, and the inbox shows what needs your attention." />
</p>

## Quick start

The easiest way is the [desktop app](./docs/DESKTOP.md#download). For a browser, run `rove --web` after installing. No coding agent yet? [Get one first](./docs/ENGINES.md#if-you-have-no-agent-yet). In a terminal:

```bash
curl -fsSL https://rove.run/install.sh | sh
export PATH="$HOME/.bun/bin:$PATH"
cd your-repo
rove
```

The script puts Rove on the `PATH` of new terminals; the `export` line does it for the one you are in. Press `n` to start your first session. You need git and at least one agent CLI on `PATH`. The script covers macOS, Linux and WSL; for npm, bun, npx and native Windows see [Install](#install).

## Why more than one agent

- **Out of quota? Switch to another agent.** When Claude Code hits its usage limit halfway through, [switch the session to Codex or any other engine](./docs/ENGINES.md). The new agent reads what the last one did and continues on the same branch.
- **Agents talk to each other directly.** One agent hands work to another with `rove api add` and gets the report back in its own tab. You don't copy text between windows.

## What you get

<p align="center">
  <img src="docs/assets/brand/promo-engines.png" alt="Any agent CLI. Pick one per task. Built in: Claude Code, Codex, GitHub Copilot, Kimi Code, Pi, OMP, IBM Bob. From the catalog, when the CLI is on your PATH: Antigravity, OpenCode, Cursor Agent, Grok CLI, Droid, Amp, Devin, Qoder CLI, Cline, Kiro CLI, Maki, Gemini CLI, Hermes, Kilo, MastraCode, Qwen Code, CodeBuddy Code. Yours: any command you register, or an engine from a mod." />
</p>

- **A worktree and branch per session.** A refactor, a bug fix and a review run at the same time without overwriting each other's files ([Concepts](./docs/CONCEPTS.md)).
- **The real CLIs.** Each session picks its engine; Rove runs that CLI with its own auth, permissions and models ([Engines](./docs/ENGINES.md)).
- **Sessions that outlive the terminal.** Quit the TUI or drop SSH, then reattach. The agents keep working on the host ([Sessions](./docs/SESSIONS.md)).
- **Review and follow-up.** Diff views with inline notes that go back as one prompt, an Inbox of agents waiting for you, and a PR from a finished session ([TUI guide](./docs/TUI.md)).
- **Read the conversation, not just the terminal.** In the browser, desktop app and phone, Chat shows a session as messages, with its tool calls folded, and you can answer it from there ([Web](./docs/WEB.md)).
- **A board for the work ahead.** Kanban keeps issues per project and starts a session from a card; an agent can file and move cards with `rove api issue-*`. Install it with `rove mod install kanban` ([Work tracking](./docs/WORK-TRACKING.md)).
- **Unattended work.** A prompt on a schedule, or when CI fails or a review is requested ([Routines](./docs/ROUTINES.md)).
- **Every computer you code on.** Register a second machine over SSH and its sessions show up in the same sidebar ([Machines](./docs/MACHINES.md)).
- **Your own pages.** Ask an agent for a release board or a tracker: it gets a row in the sidebar and keeps its data ([Spaces](./docs/SPACES.md)).
- **Your colours.** Themes for the TUI and the web, from one JSON file up to a package with its own layout ([Themes](./docs/themes.md)).

## Open it anywhere

<p align="center">
  <img src="docs/assets/brand/promo-surfaces.jpg" alt="Open it anywhere: the same sessions in a terminal window running the Rove TUI, in the Rove desktop app on its Kanban board, and on a phone showing one session's conversation." />
</p>

The terminal, the desktop app, a browser and your phone all talk to the same Rove on your computer, so they show the same sessions and the same running agents. Start a session in the terminal, check it from your phone on the way home, answer it in the browser.

| Where | How to open it |
| --- | --- |
| Desktop app | [Download](./docs/DESKTOP.md#download) for macOS, Windows or Linux; it offers to install Rove if you don't have it |
| Browser | `rove --web`, then open the link it prints ([Web](./docs/WEB.md)) |
| Terminal | `rove` |
| Phone | **Connectors → Other devices** in the web page shows a QR code; scan it with the [iOS](./docs/IOS.md) or [Android](./docs/ANDROID.md) app |
| Chat apps | Message your agent from [WeChat](./docs/WEIXIN.md) or [Lark](./docs/LARK.md) |

How the processes fit together: [Architecture](./docs/ARCHITECTURE.md). What is planned: [Roadmap](./docs/ROADMAP.md).

## Install

```bash
npm install -g @sma1lboy/rove   # offers to install Bun on first launch
bun install -g @sma1lboy/rove   # if you already run Bun
npx @sma1lboy/rove              # try it without installing
```

Rove runs on macOS, Linux and Windows, on [Bun](https://bun.sh) ≥ 1.3.11, which every install route brings along. Native Windows also needs Node.js and Git for Windows with Git Bash, and installs through npm, not the `curl` script. Details: [Quick start](./docs/QUICKSTART.md).

## Scripting and Agent API

`rove api` gives shell scripts and coding agents the same sessions. Its flags still say `task`:

```bash
rove api add --repo "$PWD" --prompt "Fix the flaky auth test."
rove api read-output --task-id <id>
rove api send --task-id <id> --prompt "Run the integration suite too."
rove api land --task-id <id>
```

Rove teaches every coding agent it finds to drive that loop. Every verb, flag and exit code is in the [Agent API reference](https://docs.rove.run/rove/api).

## Mods

<p align="center">
  <img src="docs/assets/brand/promo-mods.jpg" alt="Make it yours: you ask your agent for a board of a repo's issues and PRs, and Rove shows the GitHub Flow mod it wrote, four columns of cards by the step each is at." />
</p>

A mod is a directory with a `rove-mod.toml` manifest and commands in any language. It can add panes, react to events, register commands and settings, contribute engines, and run a process: a long-lived program whose pane the TUI and the browser both draw.

```bash
rove mod search
rove mod install owner/repo
```

The catalog is also on [rove.run/mods](https://rove.run/mods). To write one, see [mod authoring](./docs/MOD-AUTHORING.md).

## Help and development

`rove doctor` diagnoses an install; [Troubleshooting](./docs/TROUBLESHOOTING.md) has the recovery steps.

To work on Rove itself, run `bun install` then `bun run dev:sandbox`, and start with [CONTRIBUTING.md](./CONTRIBUTING.md). Shipped behavior is in the [changelog](./packages/rove/CHANGELOG.md).

## License

[MIT](./LICENSE) © Jackson Chen

## Star history

<a href="https://star-history.com/#sma1lboy/rove&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=sma1lboy/rove&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=sma1lboy/rove&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=sma1lboy/rove&type=Date" />
  </picture>
</a>
