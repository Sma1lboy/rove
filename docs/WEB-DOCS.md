# Project docs

Project docs are Markdown files that every session of a project shares, whatever worktree or engine it runs in. Open **Files** in a session and look for **Project docs**.

## Write one

Press **+** and give it a name. It opens for editing and saves as you type. **View** shows it rendered, **Edit** shows the Markdown. Right-click a document, or press **…** while it is open, to rename it, delete it, copy its path or add it to your message. Deleting shows **Undo**.

While editing, `ctrl+f` (`cmd+f` on macOS) finds and replaces, and `ctrl+s` (`cmd+s`) saves at once.

## Discuss a passage

Select text in either view and press **Quote**. The file path, the line numbers and the text go into the session's message box, so you can ask the agent about exactly those lines.

## Let an agent edit it

Agents find the documents with `rove api doc-list` and edit them as ordinary files. An engine started after the project has its first document may write to the folder without asking; restart one that was already running. When one changes a document you have open, you see the new text without reloading.

If you have unsaved text at that moment, a bar asks what to do:

| Choice | What happens |
|---|---|
| **Compare** | Shows what differs. Nothing changes |
| **Reload from disk** | Takes the version on disk. **Undo** brings your text back |
| **Overwrite** | Saves your text over the version you were shown. If the file changed again since, the bar asks again |
| **Keep my edits** | Closes the bar. Your next edit saves over the version on disk |

## Where they are kept

In `~/.rove/docs/<project>/`, outside your repository, on the machine the session runs on. Deleted documents stay in `.trash` in that folder. Two clones of one repository share the folder, because Rove recognises them by their remote. A repository that changes its remote keeps its documents, so another repository placed at the same path later finds them too.

## Limits

- A document can be up to 4 MB. One longer than 500,000 characters opens for editing only, because showing it rendered would freeze the page.
- Sessions with no folder have no project docs.
- People you share a session with cannot open them.
