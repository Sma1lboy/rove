# Checkpoints

When an engine turn starts and when it ends, Rove saves a checkpoint ref for the managed worktree (`refs/rove/checkpoints/<task>/<n>`, keeping the newest 400 and every undo point). Checkpoints capture tracked edits and untracked files (not gitignored files, submodules, [large files](#large-files), or directory sessions) without moving your branch or `HEAD`.

![Each file-changing engine turn saves a checkpoint ref without moving HEAD, and rewind snapshots current files as undo before restoring an earlier checkpoint](assets/sessions/worktree-checkpoints.svg)

```bash
rove api checkpoint-list --task-id ID   # oldest first
rove api checkpoint --task-id ID        # snapshot now
rove api rewind --task-id ID --to 3     # restore worktree files to checkpoint 3
```

`rewind --to` snapshots the current state first (`undo.n`) so you can undo the rewind, leaves your branch and conversation alone, and refuses with `TASK_BUSY` while any engine in that directory is running (`--force` overrides). Child sessions share their owner's checkpoint history (`workspaceTaskId`). When the owner is deleted and another session still uses the folder, the history moves to that session.

## Large files

A snapshot leaves out new files over 8 MB that Git does not track. It also holds at most 200 MB of new and changed files: past that, new files are left out first, then changed tracked files, largest first. A tracked file you have not changed costs nothing and does not count. The rest of the snapshot is saved as usual.

A file that was left out, at the snapshot or now, is never changed, moved or deleted by going back or by undo. The preview names it (`large`), and `checkpoint` lists it in `uncaptured`. A fork starts without a new one, and with the staged or committed version of a tracked one. **This turn** does not show it; the uncommitted changes do. A file that grew past the limit during an earlier turn shows there as deleted, though it is still in the folder.

Deleting a session with uncommitted work still saves everything first, without this limit.

Rove 0.9.345 and older do not know about files left out. If you go back to an older version and run its `rove api rewind --to N` on a snapshot taken by a newer one, it removes them; `rewind --to <undo.n>` brings them back.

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

Nothing is overwritten in place. Rove moves the current file into a private folder, puts the other version where nothing stands, and checks everything it moved before it deletes a copy. If someone changes one of these files at that moment, everything goes back and the rewind is refused. A copy a program was still writing is kept, and its path is reported as `aside`. If Rove is killed or the connection to an SSH project drops half way, either every file has gone back or every file is put back, staged versions included: when Rove starts again, or at the next snapshot, preview or rewind of that folder. The same `rewind` asked again says which: `already: true` when the files had gone back, otherwise it starts over. What someone wrote after the break is never overwritten; the preview then names the checkpoint that holds the earlier version (`cut`). A file that cannot return to its place yet stays in the private folder, is reported, and is tried again next time. The private folder is in the Git directory, or `.rove-rewind-*` in the worktree when that is on another disk.

Permissions of a folder this session changed go back when a file in it goes back.

Submodules and nested repositories stay exactly as they are, with their staged entry; the preview names the ones that changed (`repos`). `.gitmodules` stays too when a submodule was added or removed since. In a fork, submodules start empty, as in any new worktree.

A session whose files are on another computer while its engine runs here has no snapshots, so only its conversation goes back.

Files that were already there when the message was sent stay, even when Git only sees them now: ignored files, and files of nested repositories. Snapshots taken by an older Rove do not record those, so every file created since stays.

## Fork from a message

Press **Fork from here** on a message you sent, or on the last reply of a finished turn, to try another direction without touching the session you are in.

- On **your message**, the new session holds everything before it, and the message waits in its message box.
- On **a reply**, the new session holds everything up to and including that reply, and the files from when that turn ended. What you edited by hand after it is not in there.
- **Files:** the new session gets its own worktree and branch, starting at the commit and with the uncommitted files from that moment, byte for byte, with their permissions and what was staged. A Git LFS file whose content is not on that computer arrives as its pointer. Files git ignores, such as `node_modules`, and repositories nested in the worktree are not copied. If no snapshot is left from then, it gets the files as they are now, and says so.
- **Shared folder:** a session in your main checkout, a plain folder or several repositories has no snapshots, so the new session works in the same folder. A bot's fork is an ordinary session in the bot's folder. A session in the main checkout of an SSH project cannot be forked.
- **Conversation:** Claude and Codex. With another engine the new session starts with an empty conversation.

The original session keeps running and is not changed.

```bash
rove api fork-from --task-id ID --tab tab-1 --message REF            # stop before the message
rove api fork-from --task-id ID --tab tab-1 --message REF --through  # keep it and its answer
```

## Limits and direct access

Rove refuses to checkpoint or rewind (`CHECKPOINT_REFUSED`) when the directory isn't the root of its git work tree, when a rebase, `git am`, merge, cherry-pick, revert or bisect is in progress, or when the index has unresolved conflicts. A nested repository without a commit is left out of the checkpoint and named in `uncaptured`. It also refuses while the other computer is still moving files of a rewind that lost its connection; try again in a moment. If the connection to that computer is lost partway, Rove stops with `CHECKPOINT_UNREACHABLE`; ask again once it is back, and it finishes the rewind or puts every file back first. If the connection drops while a checkpoint is being saved, that checkpoint is saved whole or not at all. An automatic turn checkpoint is skipped and logged to `daemon.log`.

In the web Diff panel, the **This turn** scope shows one turn from these checkpoints: the work since the newest checkpoint while the engine is still editing, otherwise the last turn on its own. A `git pull` or rebase from an earlier turn stays out of it. **Pick a turn…** in the same menu shows any earlier turn. Before the first checkpoint it says there is none yet.

Inspect or restore directly with git:

```bash
git for-each-ref refs/rove/checkpoints/<task>
git diff refs/rove/checkpoints/<task>/3
git restore --source=refs/rove/checkpoints/<task>/3 -- path/to/file
```

A checkpoint's last parent commit holds Rove's notes on it: the staged files (`staged`), the ignored paths (`there`), and the exact bytes of files a filter changes. With an encrypting filter such as git-crypt those bytes are the readable ones, and like the refs they stay on this computer unless you push `refs/rove/*` yourself.

Deleting the session removes its checkpoint refs unless a surviving child inherits them. The contents stay in the repository's Git directory until Git's own cleanup removes them: `git gc --auto`, which some Git commands run, starts at about 6,700 loose objects and drops only unreachable ones older than two weeks. Rove does not run it for you, because it would also drop commits you lost by accident and may still want back.
