# Rove vs tmux and git worktree

A common way to run several coding agents is a tmux window per agent and a `git worktree add` per task. Rove does the same thing underneath and adds the parts you end up scripting yourself.

## What you do by hand with tmux

```bash
git worktree add ../app-auth -b auth
git worktree add ../app-search -b search
tmux new-window -c ../app-auth 'claude'
tmux new-window -c ../app-search 'codex'
```

Then you switch windows to see which agent is done, `git diff` in each directory, merge the branch you want, and remove the worktree afterwards.

## What Rove does for you

| Task | tmux + git worktree | Rove |
|---|---|---|
| New worktree and branch per task | `git worktree add` each time | Created with each session |
| See which agent is done or waiting | Switch windows and look | Sidebar marks: spinning, `●` finished, `!` needs you; Inbox |
| Survive closing SSH | tmux keeps the process | PTY host keeps the process, no tmux needed |
| Reopen a conversation after a restart | Re-run the CLI and find the session | Restarting a tab resumes it on Claude Code, Codex and others |
| Continue on another agent after a usage limit | Copy context by hand | `ctrl+a` `c`, or automatic with `engineFallback` |
| Review the diff | `git diff` in each directory | Files pane with per-file diffs; line notes go back to the agent in one prompt |
| Merge and clean up | `git merge`, `git worktree remove` | `rove api land`, `rove api delete` |
| Let an agent start other agents | Write your own scripts | `rove api` and the Rove agent skill |

## When tmux alone is enough

If you run one agent at a time on one branch, plain tmux works fine. Rove helps once you have several agents on separate branches and want to know which one needs you.

## Try it

```bash
npm install -g @sma1lboy/rove
cd your-repo
rove
```

[Quick start](QUICKSTART.md) walks through the first session, a second one in parallel, and detaching.
