# Go back to a message

When an agent went the wrong way, take back what it did since one of your messages: its file changes, the conversation, or both.

![Files this session changed go back and a file it made is removed, while files edited by you or another session and commits stay, with Undo at the end](assets/sessions/rewind-message.svg)

1. In the web chat, point at a message you sent and press **Go back to here**. On a phone, the button is under the message.
2. Read the preview. Pick **Both**, **Files** or **Conversation**.
3. Press **Go back to here**.

Your message returns to the message box with its pictures and files, ready to edit. The chat shows a row with **Undo**, which brings everything back.

**A running session is stopped first**, with the commands it left running, such as a dev server. The preview says so. If it does not stop, nothing changes.

## What happens to your files

| Changed by | Result |
|---|---|
| This session | Goes back |
| You and this session | Goes back; the preview says so |
| Only you | Stays, unless you tick it |
| Another session, or a pull | Stays |

An edit you make while the session is working counts as the session's.

Commits, pushes, pull requests, files Git ignores, and submodules stay as they are. So do [files too large to save](WORKTREES-CHECKPOINTS.md#what-is-saved), which the preview names.

## What happens to the conversation

It continues in a shortened copy, and the original is not changed. This works for Claude and Codex. Other engines take back files only.

Messages that were waiting in the queue return to the message box.

Only the conversation goes back in a session that has no checkpoints: one in your main checkout, in a plain folder, or with its files on another computer than its engine.

## From a shell

```bash
rove api rewind-preview --task-id ID --tab tab-1 --message REF
rove api rewind --task-id ID --tab tab-1 --message REF
rove api rewind --task-id ID --tab tab-1 --undo REWIND_ID
```

`REF` is a sent message's `ref` in `read-output`. Add `--only files` or `--only conversation` for one of the two, and `--include-hand` to take back your own edits too. A session cannot take itself back.

## If it is interrupted

If someone changes one of these files at that moment, or Rove is killed halfway, either every file goes back or every file is put back. Nothing written after the break is overwritten. Ask for the same `rewind` again to finish it.

## See also

- [Fork from a message](WORKTREES-FORK-MESSAGE.md): try another way and keep this one
- [Checkpoints](WORKTREES-CHECKPOINTS.md)
