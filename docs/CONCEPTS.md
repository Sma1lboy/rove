# Concepts

Seven nouns explain Rove: **Workspace**, **Session**, **Worktree**, **Terminal Tab**, **Engine**, **Daemon**, and **PTY host**.

![One workspace groups parallel sessions, each running its engine in an isolated git worktree and branch](assets/sessions/concepts-model.svg)

## Workspace

A Workspace is the sidebar group that holds related Sessions. Usually it is one git repository, though a plain folder works too. A Workspace has no conversation of its own; everything runs in a Session.

Your home directory (`$HOME`) is never a Workspace, even if it is a git repo. Sessions opened in `$HOME` go into **Ungrouped**.

## Session

A Session is one agent conversation in a Workspace: an engine, its terminal tabs, and their working directory.

| Kind | Directory | Git isolation |
|---|---|---|
| Worktree session | Worktree Rove creates | Own branch and worktree |
| Directory session | Existing folder (`rove .`) or repo checkout | Uses folder as-is |

A second conversation started from a Session is a **child session**, listed beneath its parent. It either shares the parent's directory or gets its own worktree.

### Names you will still see

CLI flags and on-disk files predate the Session and Workspace rename:

| Concept | Still appears as |
|---|---|
| Session | `task` (`--task-id`, `get-task`), `$ROVE_TASK_ID`, `~/.rove/tasks.json` |
| Workspace | `--repo` in `rove api` (and `--project` on `rove api update`) |
| Session directory | `workspace` (`--workspace-on`, `.task.workspace`) |

### Ungrouped sessions and status

Pick **No folder** on the New session page (`n` in the sidebar, `ctrl+t` in the workspace pane, or `ctrl+a` `n` / `ctrl+a` `t` anywhere) to open a session under **Ungrouped**. It gets an empty folder of its own, `~/.rove/sessions/<date>-<random>/`, and does not see your home folder unless you name a path there; to work in `$HOME` itself, pick that folder. **New shell** opens in `$HOME`. Archiving keeps the folder. Removing the session keeps it too when anything is in it, and deletes it when it is empty. The session stays there until you move it with **Move session to…** or `rove api update --project <repo>`.

Each Session has a label `status` (`backlog`, `in_progress`, `in_review`, `done`, `canceled`, `error`). Rove sets `in_progress` when the engine starts a turn; anything else is set with `rove api update --status`. Changing status does not stop engines or delete files.

### Deleting sessions and branches

**Delete behavior depends on session kind.** Deleting a directory session removes only its Rove record, never your files. Forgetting a workspace (**Remove workspace**) keeps every session, branch, and worktree.

Deleting a worktree session removes its worktree after checking for uncommitted changes, **and keeps its git branch**. Pass `--delete-branch` on `rove api delete` (or set `worktree.deleteBranch` to `true` in [Configuration](CONFIGURATION.md)) to run `git branch -d` (add `--force` for `git branch -D`). **Remote branches are deleted only with `--delete-remote`**, which also closes any open PR.

To reclaim disk space while keeping the session and branch, use the [Worktrees page](WORKTREES.md) or `rove api remove-worktree --task-id ID`.

## Worktree and branch

Every worktree session gets an isolated git worktree at `~/.rove/worktrees/<repo-key>/<task-slug>/` on its own branch, so parallel sessions cannot overwrite each other. Override the generated slug with `rove api add --worktree-name NAME`.

Worktrees outlive everything else: quitting the TUI, dropping SSH, killing an engine, or restarting the daemon never touches them.

**Watch out with shared directories:** a child session created with `ctrl+a` `c`, **New shell**, or `add --no-worktree` shares its parent's worktree. Two agents editing the same file will conflict. Use a new worktree session or `add --parent <id>` for isolation.

## Terminal Tabs and engine conversations

Each Session starts with one engine tab (`tab-1`) and can hold additional shell, editor, or read-only file/diff tabs, plus splits inside a tab. Exiting the engine CLI returns the tab to its shell prompt; the hosted terminal ends when that shell exits.

Closing every tab of a worktree session leaves its row in the sidebar; reopening it starts a fresh tab in the same worktree. Enable `sidebar.archiveOnLastTabClose` in **Settings → General → Sidebar** to archive a worktree session when `ctrl+w` closes its last tab (with an Undo toast). Closing the last tab of a directory session hides the row without deleting its record.

Deleting a parent session promotes its children; `rove api delete --cascade` removes the whole subtree.

## Engines

An engine is the real interactive coding CLI (`claude`, `codex`, `copilot`, `kimi`, `pi`, `omp`, `bob`, or a custom command) running inside the hosted terminal. Conversation history belongs to the engine, not Rove. See [Engines](ENGINES.md).

## The issue store

Rove includes a local, daemon-owned backlog at `~/.rove/issues.json`, shared across a repository and all its worktrees. Cards move across `open`, `doing`, `hold`, and `done`:

- **TUI / Web:** open Kanban, press `enter` to edit status, or `d` to delete.
- **CLI / Agents:** `rove api issue-list`, `issue-create`, `issue-update --status`, `issue-delete`.

## Common workflows

**Fan out many attempts:**

```bash
rove api add --repo "$PWD" \
  --agents claude:2,codex:2 \
  --prompt "Try independent approaches to simplify the auth flow."
```

Each attempt gets its own session and worktree. Compare with `rove api collect` and merge with `rove api land`.

**Work over SSH:** run Rove on the machine holding your code. Dropping SSH leaves the daemon and PTY host running; reconnect and run `rove` to reattach.

## In this section

- [Daemon, PTY host and files on disk](CONCEPTS-PROCESSES.md)
- [Glossary](GLOSSARY.md)
