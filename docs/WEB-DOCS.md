# Project docs

Project docs are Markdown files that every session of a project shares, whatever worktree or engine it runs in. Open **Files** in a session and look for **Project docs**. For a session on another computer the title names that computer: each one keeps its own documents.

## Write one

Press **+** and give it a name. It opens for editing and saves as you type. **View** shows it rendered, and **Edit** lets you change it the way it looks. Right-click a document, or press **…** while it is open, to rename it, delete it, copy its path or add it to your message. Deleting shows **Undo**.

While editing, type `/` on an empty line to insert a heading, list, table or code block, or use the buttons above the text. The outline button lists the headings. On a phone the buttons sit below the text, and **More** (`…`) holds the rest, including the outline and find. `ctrl+f` (`cmd+f` on macOS) finds text, and `ctrl+s` (`cmd+s`) saves at once.

The **Edit Markdown** button switches to the Markdown source, where `ctrl+f` also replaces. On a phone, undo, redo and find are in the bar at the bottom. The browser remembers which one you used.

Saving changes only the blocks you edited. Everything else in the file stays byte for byte as it was. HTML blocks, front matter, comments, footnotes and link definitions appear as their source in a dashed box, and you can edit them there. A file that mixes two kinds of line endings opens as Markdown, with a line saying why.

Links in a document open beside it. In **View**, click one; in **Edit**, use Ctrl+click (Cmd+click on a Mac) or **Link → Open link**. `[plan](plan.md)` opens another project document, and a full path such as `/home/me/app/src/a.ts#L12` opens that file. A relative path counts from the documents' own folder, so one that names no document there, for example `src/a.ts`, stays plain text. A path to a project document in a chat opens the shared document too, at the line the link names.

## Discuss a passage

Select text, in **View** or while editing, and press **Quote**. The file path, the line numbers and the text go into the session's message box, so you can ask the agent about exactly those lines.

## Write notes and send them together

Select text and press **Note** to say what should change there. Write as many notes as you like, pick a session next to **Send**, and they go out as one message with the path, the line numbers and the quoted text.

- Noted passages are marked in the text, and a note moves with its passage when the document changes. If the passage itself was rewritten or deleted, the note says so. Notes also stay with a document that is renamed.
- Unsent notes stay in this browser, also after a reload. They leave the list once they are sent.

## Sessions that follow a document

A session follows a document once it quoted it, edited it or was sent notes on it. The eye icon above the document shows how many do.

When the document changes, a following session is not interrupted. Its next turn starts with a short note that names the document, who changed it and which sections. It is not told about its own edits, or about changes that were undone before it heard of them. In the list behind the eye icon, **Tell it now** sends the note at once and **Unfollow** stops it.

Claude Code and Codex get the note with whatever you type, wherever you type it. Other engines get it in front of the next message you send or queue through Rove, because they have no hook that can carry it; text typed straight into their terminal does not bring it.

## Let an agent edit it

Agents find the documents with `rove api doc-list` and edit them as ordinary files. An engine started after the project has its first document may write to the folder without asking; restart one that was already running. When one changes a document you have open, you see the new text without reloading.

If you have unsaved text at that moment, a bar asks what to do:

| Choice | What happens |
|---|---|
| **Compare** | Shows what differs. Nothing changes |
| **Reload from disk** | Takes the version on disk. **Undo** brings your text back |
| **Overwrite** | Saves your text over the version you were shown. If the file changed again since, the bar asks again |
| **Keep my edits** | Closes the bar. Your next edit saves over the version on disk |

Until it is saved, your text is also kept in this browser, and is there again [after a crash](WEB-FILES.md#edit-a-file).

## See who changed what, and go back

**History**, next to **View** and **Edit**, lists every version with who made it and when. Open one to see the lines it changed. **Restore this version** writes that text back as a new version, and **Undo** returns to what you had. Text you typed just before is saved as a version first. If the file being replaced is over 4 MB or not UTF-8 text, History has no copy of it. Rove then puts the file itself in `.trash`, offers its path, and there is no **Undo**.

- A session is named only when its own record shows it writing that change to that document. Otherwise the version says **Not sure who**, for example after an edit in another program or by a shell script.
- Your edits, or one session's, less than a minute apart count as one version. Changes by somebody Rove cannot name are all kept.
- A document keeps its history when it is renamed. Deleted ones are under **Deleted documents** at the end of the list, and come back with their history.

## Bring a file in, or save a copy out

The button next to **+** imports a file. Pick one of the repository's Markdown files or type any path on the computer the session runs on. Rove copies it, and the original stays as it is. **History** keeps where it came from.

**Save a copy to…** in a document's menu writes it to a file, by default the one it was imported from, in this session's worktree. You see what would change there first. If that file changes after you looked, nothing is written and you see the new difference. Agents have no command for this. **Download** saves the file through your browser.

Text you typed just before is saved first, also before **Share…** and **Download**. If it cannot be saved, nothing opens and Rove says why.

## Share a document

**Share…** publishes the document as a web page on [your own page server](SHARING.md#setting-up-the-page-server), and shows you the page first. Anyone with the link can read it.

- Publishing again, from any session or after a rename, updates the page behind the same link. If the document changed after you looked, nothing is published until you have seen the new text.
- HTML in the document is shown as text and never runs. Pictures that exist only on your computer are left out, and Rove says how many.
- Notes that readers leave on the page [go to your Inbox](SHARING.md#pages).
- A page server with the default settings drops a page that nobody opens for a day. Every visit starts the day again. To bring a dropped page back under the same link, open **Share…** and press **Update page**.
- Rove cannot take a page down.

## Where they are kept

In `~/.rove/docs/<project>/`, outside your repository, on the machine the session runs on. Deleted documents stay in `.trash` in that folder. Two clones of one repository share the folder, because Rove recognises them by their remote. A repository that changes its remote keeps its documents, so another repository placed at the same path later finds them too.

## Limits

- A document can be up to 4 MB. One longer than 500,000 characters opens as Markdown only, because showing it formatted would freeze the page.
- History keeps the last 200 versions of a document, and 256 MB or 5,000 versions per project. A document past its limit loses the version that was replaced soonest; a project past its limit loses its oldest versions. The latest text of a document always stays.
- Sessions with no folder have no project docs.
- People you share a session with cannot open them.
