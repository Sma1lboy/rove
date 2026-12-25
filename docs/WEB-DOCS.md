# Project docs

Project docs are Markdown files that every session of a workspace shares, whatever worktree or engine it runs in. Keep a plan or a decision there, and point any agent at it.

![A project document in Edit, shown formatted with a table and a checklist, beside the Project docs list in Files](assets/clients/web-docs-edit.png)

1. Open **Files** in a session and find **Project docs**.
2. Press **+** and give the document a name.
3. Type. It saves by itself.

To ask an agent about a passage, select it and press **Quote**. The path, the line numbers and the text go into the message box.

## Write

**Edit** shows the document formatted, and **View** is for reading.

| Do this | To |
|---|---|
| Type `/` on an empty line | Insert a heading, list, table or code block |
| `ctrl+f` (`cmd+f`) | Find text |
| `ctrl+s` (`cmd+s`) | Save at once |
| **Edit Markdown** | Switch to the source |
| **…** | Rename, delete, copy the path, share or save a copy |

Saving rewrites only the blocks you edited. HTML, front matter and comments show as source in a dashed box.

Click a link in **View** to open it beside the document. `[plan](plan.md)` opens another project document, and a full path such as `/home/me/app/src/a.ts#L12` opens that file.

## Let an agent edit it

Agents find the documents with `rove api doc-list` and edit them as ordinary files. You see the new text without reloading. If you have unsaved text at that moment, [a bar asks what to do](WEB-FILES-EDIT.md#when-an-agent-changes-it-too).

An engine that was already running when you made the workspace's first document may ask before writing there. Restart it to stop that.

## Where they are kept

In `~/.rove/docs/<project>/`, outside your repository, on the machine the session runs on. Two clones of one repository share the folder. Another computer keeps its own.

## Limits

- A document can be up to 4 MB. Over 500,000 characters it opens as source only.
- Sessions with no folder have no project docs.
- People you share a session with cannot open them.

## See also

- [Notes and followers](WEB-DOCS-NOTES.md): tell sessions what should change
- [History](WEB-DOCS-HISTORY.md): who changed what, and going back
- [Import, copy and share](WEB-DOCS-SHARE.md)
