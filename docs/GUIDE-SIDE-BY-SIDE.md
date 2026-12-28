# Run Claude Code and Codex side by side

Rove runs Claude Code, Codex and other coding agent CLIs at the same time on one repo, each session in its own git worktree and branch, so the agents never overwrite each other's files.

Doing this by hand means a `git worktree add` per agent, a terminal per worktree, and remembering which branch is which. Rove does those steps when you create a session and lists every session in one sidebar.

## Set up

Install Rove and sign in to the engine CLIs you want to use (`claude`, `codex`, and so on):

```bash
npm install -g @sma1lboy/rove
rove doctor     # confirms git and each engine CLI are found
```

## Two agents on two tasks

1. `cd` into your repo and run `rove`.
2. Press `ctrl+a` `n`. Click **Choose folder** to pick your repo, then pick the base branch and **claude** in the chips below the message box, and press **Create**.
3. Press `ctrl+a` `n` again and create a second session with **codex**.

Each session gets its own worktree and branch from the same base. Its sidebar row spins while the agent works, turns `●` when a turn finishes, and shows `!` when the agent is waiting for you. Press `ctrl+a` `z` in either session to read its diff.

## Both agents on the same task

To compare how each agent solves one problem, send one prompt to both:

```bash
rove api add --repo "$PWD" --agents claude:1,codex:1 \
  --prompt "Add input validation to the signup form. Commit when tests pass."
```

Compare the two branches and merge the one you want:

```bash
rove api collect --task-ids <a>,<b> --pretty
rove api land --task-id <winner>
```

[Fan out and fan in](ORCHESTRATION-FAN-OUT.md) covers more attempts and cleanup.

## Hand a task from one agent to the other

When Claude Code stops halfway (a usage limit, or you want a second opinion), press `ctrl+a` `c` in its tab and pick Codex. Codex starts in the same worktree and branch and gets the path to Claude's transcript, so it can read what was already done. See [When a coding agent hits its usage limit](GUIDE-USAGE-LIMIT.md).

## Other engines

The same steps work for Antigravity, GitHub Copilot, OpenCode, Cursor Agent, Kimi, Pi and any CLI you register. Rove lists an engine once its binary is on `PATH` ([Engines](ENGINES.md)).
