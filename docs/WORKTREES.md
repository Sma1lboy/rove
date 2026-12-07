# Managing worktrees

Managed sessions run in isolated git worktrees so parallel agents never touch each other's files. Use the Worktrees page (`ctrl+q`, then `x`) or `rove api worktree-*` commands to inspect, land, checkpoint, and clean them up.

![The Worktrees page listing non-main worktrees with on remote, dirty, not pushed, and in main status badges](assets/sessions/tui-worktrees.png)

For concepts, see [Concepts](CONCEPTS.md). To start or adopt a session, see [The TUI](TUI-SESSIONS.md#creating-a-session).

## Where worktrees live and branch names

Managed worktrees default to `~/.rove/worktrees/<repo-basename>-<hash>/<slug>`. Change the root in **Settings → General → Worktree location** (`$project_dir` expands to each workspace's root). Remote SSH workspaces use `<project>/.rove/worktrees/<slug>`.

- **Branch naming:** derived from the session title, matching the repo's dominant prefix (`feat/`, `fix/`, `chore/`) or bare kebab-case (capped at 32 characters, with `-2`/`-3` on collision). Override with `--branch`, `rove api update --branch`, or `b` in the sidebar. A `new-task` placeholder branch renames automatically once the session gets a real title (unless it already has an upstream).
- **Branch prefix:** commit `<repo>/.rove/branch-prefix` with one line (for example `jc/` or `team-a-`) and every derived branch in that repo starts with it, as in `jc/feat/add-login-flow`; the type convention is read past the prefix. Explicit branch names are left as given, and a prefix git would reject is ignored.
- **Move to another workspace:** use **Move session to…** in the row menu or `rove api update --task-id ID --project PATH`. This regroups sidebar rows without moving the checkout, branch, or running engine; children follow their parent.
- **Cloned ignored directories:** on macOS APFS, new local worktrees copy-on-write clone `node_modules` (including `packages/*/node_modules`), `.venv`, `target`, and `.build` before `.rove/init.sh` runs. Disable with `worktree.cloneIgnored` or customize with `.rove/clone-dirs` ([Configuration](CONFIGURATION-REFERENCE.md#cloned-ignored-directories)).
- **Pre-warmed worktrees:** Rove keeps up to two spare checkouts per local workspace you use, so the next session skips the checkout. Set `worktree.poolSize` to change or disable it ([Configuration](CONFIGURATION-REFERENCE.md#pre-warmed-worktrees)).

## Worktrees page

Press `ctrl+q`, then `x` to open the Worktrees page (`↑`/`↓` select, `l` land, `d` delete, `esc`/`q` exit). It lists non-main branch worktrees across all saved local workspaces.

| Badge | Meaning |
|---|---|
| `rove` | Lives under a Rove worktree root (not necessarily tracked) |
| `dirty` | Modified, staged, or untracked files (`git status --porcelain`) |
| `on remote` / `not pushed` | Whether the branch exists on `origin` |
| `remote unknown` | Remote check unavailable or timed out |
| `PR open` / `merged (PR)` / `PR closed` | GitHub PR state for the branch |
| `in main` | Zero commits ahead of the default branch |
| `stale` | No stronger signal and untouched for over 14 days |

`dirty` reflects `git status --porcelain` only. Deletion also checks gitignored files under 64 MB (such as `HANDOFF.md` or `.scratch/`), so a clean-looking row can still require force-delete.

Adopt an untracked worktree via **New session → Adopt Worktree** or `rove adopt` before landing it. Remote and PR badges never bypass the dirty check.

## Spotlight main-repo mirror

Tools pinned to the main repository path (Xcode, Android Studio, single-port Docker or local dev servers) can run a managed task's latest worktree files in place with `rove api spotlight`:

```bash
rove api spotlight --task-id ID              # enable (or --on --task-id ID)
rove api spotlight --status                  # list active spotlights (optional --repo / --task-id)
rove api spotlight --off --task-id ID        # stop watching and restore main repo
rove api spotlight --off --repo /path/to/repo
```

- **Scope:** local managed single-repo worktrees only. Remote, directory (`kind: "dir"`), LayerFS, and multi-repo tasks are rejected with `SPOTLIGHT_UNSUPPORTED`.
- **One active task per main repo:** enabling Spotlight for a different task on a repo that already has an active Spotlight is refused with `SPOTLIGHT_ACTIVE` (disable the current one with `--off` first). Calling `--on` for the already-active task triggers an immediate sync.
- **Safety and baseline restore:** enabling requires a clean main repo working tree (no tracked or untracked changes, no in-progress rebase/merge/cherry-pick/revert/bisect, no unresolved conflicts — otherwise `SPOTLIGHT_DIRTY_BASE` or `SPOTLIGHT_REFUSED`). Before writing any files, Rove saves the main repo's clean state to `refs/rove/spotlight/baseline`. Snapshots use temporary git index files so neither branch nor `HEAD` moves.
- **Live incremental sync:** changes in the target worktree sync after a 300ms debounce, preserving unchanged file mtimes and ignoring `.git` and gitignored paths (`node_modules/`, build outputs, etc.).
- **Automatic cleanup and recovery:** `--off`, deleting the task, removing its worktree, or stopping the daemon automatically stops the watcher, restores the main repo to its exact pre-spotlight clean tree, and deletes `refs/rove/spotlight/baseline`. If a daemon exits uncleanly leaving `refs/rove/spotlight/baseline` behind, `rove api spotlight --off --repo PATH` recovers and restores the main repo from that ref.

## Troubleshooting

- **Land says worktree is not tracked:** adopt it first or merge manually.
- **Land refuses a dirty base checkout:** commit changes in the base checkout rather than using `git stash` (the stash stack is shared across all linked worktrees).
- **Land reports conflicts:** Rove has already aborted the merge; resolve manually and retry.
- **A removed row returns:** check `~/.rove/daemon.log` for git lock or permission errors.
- **Remote state says unknown:** check `git remote -v`, network access, and `gh auth status`.

## In this section

- [Fork a session with its uncommitted work](WORKTREES-FORK.md)
- [Land a branch](WORKTREES-LAND.md)
- [Remove and reclaim worktrees](WORKTREES-REMOVE.md)
- [Checkpoints](WORKTREES-CHECKPOINTS.md)
- [LayerFS sessions (experimental)](WORKTREES-LAYERFS.md)
