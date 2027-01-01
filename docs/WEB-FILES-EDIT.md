# Edit a file

Fix a line yourself without leaving Rove. Your text is saved as you type, and an agent's change is never overwritten without asking.

![retry.ts open beside the file list, with coloured code, line numbers and the word Saved](assets/clients/web-files-edit.png)

Open a text file and type. On a phone a file opens to read: press **Edit** at the bottom right to type, and **Done** when you are finished.

The file's name at the top opens its menu: undo, redo, find and replace, **Diff** when the file has changes, copy its path. Files with a drawn view (Markdown, tables, diagrams, notebooks, SVG) open in it; **Source** opens the text, **Preview** goes back. JSON opens as text with its tree under **Preview**, and an HTML file with its page under **Preview**.

| Key | What it does |
|---|---|
| `ctrl+s` | Save now |
| `ctrl+f` | Find and replace |
| `ctrl+z` | Undo |
| `ctrl+d` | Also select the next place with the same text, and type in both |
| `ctrl`-click | Add a cursor there |
| `ctrl+shift+[`, `ctrl+shift+]` | Fold or unfold the block at the cursor |

On macOS, use `cmd`, and `cmd+option+[` and `]` to fold. On a phone, undo, redo and find are beside **Done**. Undo takes back your own edits only, until the page is reloaded.

To fold a block with the mouse, point at the line numbers and press the arrow. On a touch screen, tap the line number. In the find box, **Replace** opens the replace field. A line over 5,000 characters, as in minified code, has no colours.

## Comment on the code

Select some code: **Comment** and **Quote** show above it. On a touch screen they are **Note** and **Quote**, below it, and they work without pressing **Edit**.

- **Comment** writes a note on the selected code. The notes are counted at the bottom; send them to the session together when you are done.
- **Quote** puts the code into the message box, with its path and line numbers.

## When an agent changes it too

If you have unsaved text, nothing is written and a bar asks:

| Choice | What happens |
|---|---|
| **Compare** | Shows what differs. Nothing changes |
| **Reload from disk** | Takes the version on disk; **Undo** brings yours back |
| **Overwrite** | Saves your text over the version you were shown |
| **Keep my edits** | Closes the bar; your next edit saves over the disk |

If another program saves at the same instant, one of the two texts goes to a copy next to the file, such as `notes.rove-1a2b3c4d.md`. The bar names it.

## If the page closes or crashes

Unsaved text is kept in the browser while you type. Open the file for editing again in the same browser and it is back; a crash loses about the last second. If the file did not change meanwhile, the text is saved by itself.

In a large file, over a million characters:

- A crash loses up to the last 3.5 seconds of typing.
- If you close or reload the page right after typing, the browser may ask first. If you leave anyway, the last few seconds can be missing.
- If the browser's storage does not answer, Rove opens the file as it is on disk and says that unsaved text may be missing. Nothing is deleted: open the file again to retry.
- Unsaved text that nobody opens again is removed after 30 days.

In a private window, unsaved text lasts only while the browser is open.

## What a save keeps

Line endings, permissions and a missing last newline stay as they were. Another hard link to the file keeps the old text, and Finder tags on macOS are lost.

A file that is not UTF-8 asks for its encoding first: GBK / GB18030, Big5, Shift JIS, EUC-KR, Windows-1252, UTF-16 LE or UTF-16 BE. It is saved in the same one.

## Limits

- Files over 50 MB, and files of an `ssh://` workspace, open to read only.
- On another computer with an older Rove, the limit is 4 MB in UTF-8.
- If the browser has no room for unsaved text, **Not stored yet** shows until it is saved.
- Safari on an iPhone does not ask before it reloads a page. Safari may also close a busy page without asking.

## See also

- [Find and open files](WEB-FILES.md)
- [Project docs](WEB-DOCS.md): Markdown that every session shares
