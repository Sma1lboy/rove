# Checkpoints

When an engine turn starts and when it ends, Rove saves a checkpoint ref if files in the managed worktree changed (`refs/rove/checkpoints/<task>/<n>`, keeping the newest 200 and every undo point). Checkpoints capture tracked edits and untracked files (not gitignored files, submodules, or directory sessions) without moving your branch or `HEAD`.

![Each file-changing engine turn saves a checkpoint ref without moving HEAD, and rewind snapshots current files as undo before restoring an earlier checkpoint](assets/sessions/worktree-checkpoints.svg)

```bash
rove api checkpoint-list --task-id ID   # oldest first
rove api checkpoint --task-id ID        # snapshot now
rove api rewind --task-id ID --to 3     # restore worktree files to checkpoint 3
```

`rewind --to` snapshots the current state first (`undo.n`) so you can undo the rewind, leaves your branch and conversation alone, and refuses with `TASK_BUSY` while any engine in that directory is running (`--force` overrides). Child sessions share their owner's checkpoint history (`workspaceTaskId`). When the owner is deleted and another session still uses the folder, the history moves to that session.

## Go back to a message

In the web chat, point at a message you sent and press **Go back to here** (on a phone the button sits under the message). A preview lists what will change, then you pick files, conversation, or both.

- **Files:** only what this session changed since that message goes back. Files changed by another session in the same folder, pulled from the remote, or ignored by git stay. A file only you edited stays unless you tick it; one that both you and the session edited goes back, and the preview says so. An edit you make while the session is working counts as the session's.
- **Conversation:** it continues in a shortened copy, and your message returns to the message box with its pictures and files attached. The original conversation is not changed. This works for Claude and Codex; other engines take back files only.
- **Running session:** it is stopped first, with the commands still running under it, and then opens again. If it does not stop, nothing changes. A session cannot take itself back. The preview says when a session has background commands, such as a dev server, that stop with it, idle or not. Messages that were waiting in its queue return to the message box; until they are there, they stay in the queue marked "Not sent", so closing the page loses nothing. Messages sent meanwhile wait until it is open.
- **Undo:** the chat shows a row with **Undo**, which brings files and conversation back, and then **Redo**. It is there even if Rove stopped halfway through. A file you edited after going back keeps your edit; `--include-hand` takes that back too.

Commits, pushes, pull requests and anything the engine did outside these files stay as they are. Without checkpoints (a session in your main checkout or a plain folder) only the conversation goes back.

```bash
rove api rewind-preview --task-id ID --tab tab-1 --message REF
rove api rewind --task-id ID --tab tab-1 --message REF
rove api rewind --task-id ID --tab tab-1 --undo REWIND_ID
```

`REF` is a sent message's `ref` in `read-output`.

Files come back byte for byte, with their line endings, encoding and permissions, whatever Git attributes or filters say. Git LFS files come from the copies already on that computer; one whose content is not there is kept and listed as `missing`, and nothing is downloaded. Only a file's content, mode and place are restored: a change to nothing but line endings or permissions does not count as a change, as in `git status`.

Nothing is overwritten in place. Rove moves the current file into a private folder, puts the other version where nothing stands, and checks everything it moved before it deletes a copy. If someone changes one of these files at that moment, everything goes back and the rewind is refused. A copy a program was still writing is kept, and its path is reported as `aside`. If Rove is killed half way, the next snapshot or rewind of that folder tidies up, and Undo still works. A file that cannot return to its place yet stays in the private folder, is reported, and is tried again next time. The private folder is in the Git directory, or `.rove-rewind-*` in the worktree when that is on another disk.

Files that were already there when the message was sent stay, even when Git only sees them now: ignored files, and files of nested repositories. Snapshots taken by an older Rove do not record those, so every file created since stays.

## Limits and direct access

Rove refuses to checkpoint or rewind (`CHECKPOINT_REFUSED`) when the directory isn't the root of its git work tree, when a rebase, `git am`, merge, cherry-pick, revert or bisect is in progress, or when the index has unresolved conflicts. A nested repository without a commit is left out of the checkpoint and named in `uncaptured`. An automatic turn checkpoint is skipped and logged to `daemon.log`.

In the web Diff panel, the **This turn** scope shows one turn from these checkpoints: the work since the newest checkpoint while the engine is still editing, otherwise the last turn on its own. A `git pull` or rebase from an earlier turn stays out of it. **Pick a turn…** in the same menu shows any earlier turn. Before the first checkpoint it says there is none yet.

Inspect or restore directly with git:

```bash
git for-each-ref refs/rove/checkpoints/<task>
git diff refs/rove/checkpoints/<task>/3
git restore --source=refs/rove/checkpoints/<task>/3 -- path/to/file
```

A checkpoint's last parent commit holds Rove's notes on it: the staged files (`staged`), the ignored paths (`there`), and the exact bytes of files a filter changes. With an encrypting filter such as git-crypt those bytes are the readable ones, and like the refs they stay on this computer unless you push `refs/rove/*` yourself.

Deleting the session removes its checkpoint refs unless a surviving child inherits them.
