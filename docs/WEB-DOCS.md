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

## See who changed what, and go back

**History**, next to **View** and **Edit**, lists every version with who made it and when. Open one to see the lines it changed. **Restore this version** writes that text back as a new version, and **Undo** returns to what you had. Text you typed just before is saved as a version first. If the file being replaced is over 4 MB or not UTF-8 text, History has no copy of it. Rove then puts the file itself in `.trash`, offers its path, and there is no **Undo**.

- A session is named only when its own record shows it writing that change to that document. Otherwise the version says **Not sure who**, for example after an edit in another program or by a shell script.
- Your edits, or one session's, less than a minute apart count as one version. Changes by somebody Rove cannot name are all kept.
- A document keeps its history when it is renamed. Deleted ones are under **Deleted documents** at the end of the list, and come back with their history.

## Bring a file in, or save a copy out

The button next to **+** imports a file. Pick one of the repository's Markdown files or type any path on the computer the session runs on. Rove copies it, and the original stays as it is. **History** keeps where it came from.

**Save a copy to…** in a document's menu writes it to a file, by default the one it was imported from, in this session's worktree. You see what would change there first. If that file changes after you looked, nothing is written and you see the new difference. Agents have no command for this. **Download** saves the file through your browser.

## Share a document

**Share…** publishes the document as a web page on [your own page server](SHARING.md#setting-up-the-page-server), and shows you the page first. Anyone with the link can read it.

- Publishing again, from any session or after a rename, updates the page behind the same link. If the document changed after you looked, nothing is published until you have seen the new text.
- HTML in the document is shown as text and never runs. Pictures that exist only on your computer are left out, and Rove says how many.
- Notes that readers leave on the page [go to your Inbox](SHARING.md#pages).
- Rove cannot take a page down. Delete it on your page server.

## Where they are kept

In `~/.rove/docs/<project>/`, outside your repository, on the machine the session runs on. Deleted documents stay in `.trash` in that folder. Two clones of one repository share the folder, because Rove recognises them by their remote. A repository that changes its remote keeps its documents, so another repository placed at the same path later finds them too.

## Limits

- A document can be up to 4 MB. One longer than 500,000 characters opens for editing only, because showing it rendered would freeze the page.
- History keeps the last 200 versions of a document, and 256 MB or 5,000 versions per project. A document past its limit loses the version that was replaced soonest; a project past its limit loses its oldest versions. The latest text of a document always stays.
- Sessions with no folder have no project docs.
- People you share a session with cannot open them.
