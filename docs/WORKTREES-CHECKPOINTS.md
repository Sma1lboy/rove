# Checkpoints

Rove saves the files of a session's worktree when a turn starts and when it ends, so you can put back any earlier state. Your branch and commits never move.

![Each turn saves a checkpoint without moving HEAD, and rewind saves the current files as an undo point before it restores an earlier checkpoint](assets/sessions/worktree-checkpoints.svg)

To take back what an agent did after one of your messages, use [Go back to a message](WORKTREES-REWIND.md) in the web chat. To put back every file from a shell:

```bash
rove api checkpoint-list --task-id ID   # oldest first
rove api checkpoint --task-id ID        # save one now
rove api rewind --task-id ID --to 3     # restore every file to checkpoint 3
```

`rewind --to` saves the current state first and returns its number as `undo.n`. Run `rewind --to` with that number to undo. The conversation stays as it is.

It refuses with `TASK_BUSY` while an engine in that folder is working. `--force` overrides that.

## See one turn

In the web **Diff** panel, pick **This turn** for the work of the current or last turn. **Pick a turn…** shows an earlier one.

## What is saved

| Saved | Left out |
|---|---|
| Changed tracked files | Files Git ignores |
| New files up to 8 MB | New files over 8 MB |
| Up to 200 MB of changes | The largest files past that |
| | Submodules and nested repositories |

A file that was left out is never changed, moved or deleted by going back. `checkpoint` names it in `uncaptured`.

Rove keeps the newest 400 checkpoints and every undo point. Child sessions in the same folder share them. Deleting the session removes them, unless another session still uses the folder. Then they move to that session. If the connection to another computer is lost meanwhile, Rove tries once more, then says how many did not move; those stay in the repository under the deleted session's id.

## When Rove refuses

You get `CHECKPOINT_REFUSED` during a merge, rebase, cherry-pick, revert or bisect, or with unresolved conflicts. Finish that first.

`CHECKPOINT_UNREACHABLE` means the connection to the computer with the files was lost. Try again once it is back: Rove finishes the rewind, or puts every file back first. If it is lost while a checkpoint is being saved, that checkpoint is saved whole or not at all.

A session in your main checkout or a plain folder has no checkpoints.

**Rove 0.9.345 and older do not know about files left out.** If you go back to such a version, its `rewind --to` removes them from the folder. `rewind --to` with the `undo.n` it returns brings them back.

## Use Git directly

Each checkpoint is a Git ref:

```bash
git for-each-ref refs/rove/checkpoints/<task>
git diff refs/rove/checkpoints/<task>/3
git restore --source=refs/rove/checkpoints/<task>/3 -- path/to/file
```

They stay on this computer unless you push `refs/rove/*` yourself. With an encrypting filter such as git-crypt, they hold the readable contents.

## See also

- [Go back to a message](WORKTREES-REWIND.md)
- [Fork from a message](WORKTREES-FORK-MESSAGE.md)
