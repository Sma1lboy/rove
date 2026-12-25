# Edit a file

Fix a line yourself without leaving Rove. Your text is saved as you type, and an agent's change is never overwritten without asking.

![retry.ts open in Edit beside the file list, with coloured code, line numbers and the word Saved](assets/clients/web-files-edit.png)

Open a text file and press **Edit** (on a phone, **More** > **Edit**). **View** goes back.

| Key | What it does |
|---|---|
| `ctrl+s` | Save now |
| `ctrl+f` | Find and replace |
| `ctrl+z` | Undo |

On macOS, use `cmd`. On a phone, undo, redo and find are in the bar at the bottom. Undo takes back your own edits only, until the page is reloaded.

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

## What a save keeps

Line endings, permissions and a missing last newline stay as they were. Another hard link to the file keeps the old text, and Finder tags on macOS are lost.

A file that is not UTF-8 asks for its encoding first: GBK, Big5, Shift JIS, EUC-KR, Windows-1252 or UTF-16. It is saved in the same one.

## Limits

- Files over 50 MB, and files of an `ssh://` project, cannot be edited here.
- On another computer with an older Rove, the limit is 4 MB in UTF-8.
- Over 5 million characters, unsaved text does not fit in the browser. **Not stored yet** shows until it is saved.

## See also

- [Find and open files](WEB-FILES.md)
- [Project docs](WEB-DOCS.md): Markdown that every session shares
