# Fork from a message

Try another direction from any point of a chat without touching the session you are in. The fork gets the conversation up to there and the files as they were then.

![Fork from here on a message opens a second session with everything before it, the files from that moment, and the message waiting in its box, while the first keeps running](assets/sessions/fork-message.svg)

In the web chat, press **Fork from here**:

| On | The new session holds |
|---|---|
| A message you sent | Everything before it; the message waits in its box |
| The last reply of a finished turn | Everything up to and including that reply |

It opens in its own worktree and branch. The original session keeps running.

## What comes along

| | |
|---|---|
| Uncommitted changes from that moment | Yes, with what was staged |
| Files Git ignores, such as `node_modules` | No |
| Nested repositories and submodules | No, submodules start empty |
| [New files too large to save](WORKTREES-CHECKPOINTS.md#what-is-saved) | No |
| The conversation | Claude and Codex; other engines start empty |

If no checkpoint is left from then, the fork gets the files as they are now, and says so.

**A session in your main checkout, a plain folder or several repositories forks into the same folder**, because it has no checkpoints. Both sessions then edit the same files. A session in the main checkout of an SSH workspace cannot be forked.

## From a shell

```bash
rove api fork-from --task-id ID --tab tab-1 --message REF            # stop before the message
rove api fork-from --task-id ID --tab tab-1 --message REF --through  # keep it and its answer
```

`REF` is a sent message's `ref` in `read-output`.

## See also

- [Go back to a message](WORKTREES-REWIND.md)
- [Fork a session](WORKTREES-FORK.md) as it is now, ignored files included
