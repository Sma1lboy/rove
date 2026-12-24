# Find, open and edit files

Open **Files** in the side panel of a session. The box at the top searches the text of its files, and the button beside it opens a file by name. On a phone, both are in the **Files** view; in a bot's chat, the folder button at the top opens it.

## Open a file by name

Press `ctrl+a` `g` (**PROPOSED**; `cmd+p` in Rove Desktop on macOS) or the button beside the search box.

| Type | What happens |
|---|---|
| nothing | Files you opened last, then files the session changed |
| `retry` or `chrg retry` | Files whose name or path matches; letters may be skipped, and a match in the name comes first. Files that Git ignores, such as `.env`, come after the others |
| `src/db.ts:42` or `src/db.ts:42:7` | Opens the file at line 42, with the word at column 7 marked |
| a path copied from somewhere else | `src/db.ts(42,7)`, a path in quotes or backticks, `a/src/db.ts` from a diff and `file://…` work as pasted |
| `rerty` | With one letter wrong, missing, extra or swapped, a word of four letters or more still finds the file when nothing matches as typed |
| `~/`, `/` or `../` | Lists that folder; `enter` or `tab` goes into a folder |

Ignored files inside `node_modules`, tool caches such as `.next` or `.cache`, and other worktrees are left out, and at most 50,000 ignored files are looked at.

A file outside the session opens the same way, if your account on that computer can read it.

## While a file is open

An open file follows the one on disk: when an agent changes it, the preview shows the new version within a few seconds. A large file that keeps changing is read again less often, once a minute at most for several MB. If the file is deleted or renamed, Rove says it is gone, and shows it again when it returns. A file on another computer is checked every 10 seconds. A recording played over the relay stays as it was loaded; press **Reload** for the new one.

A new file over 8 MB is listed without a line count, and text over 64 MB is not shown as source.

Select code and press **Quote** to put it in the message box with the file's path and line numbers.

Opening a file at a line shows its source. Open it again without a line and you are back in the preview.

## Search text

Type in the box, or press `ctrl+a` `shift+f` (**PROPOSED**; `cmd+shift+f` in Rove Desktop on macOS). Results are grouped by file and appear while the search runs. Click one to open the file with the matched words marked, or use `↑`, `↓` and `enter`. `esc` clears the search.

- **Match case**, **Whole word** and **Regex** (Perl style, or POSIX extended when your Git was built without it) sit under the box.
- **This session** picks another folder to search, inside or outside the session.
- Files that Git ignores are left out. So are files over 128 MB; the line under the box says how many. The file search in the terminal leaves them out without saying so.
- **Stop** keeps what was found so far. Typing on, clearing the box or leaving the view ends the search on the computer too.
- While the list is open it follows the files: it searches again a few seconds after they change (30 seconds on another computer), less often when a search is slow. A search you stopped stays as it is.

A search lists at most 2,000 matching lines, 100 per file, and ends after 30 seconds. Two searches run at once; a third waits.

For a session on another computer, the search runs there and results appear as they are found. If the connection drops, what was found stays, marked as not finished, with **Search again**. A computer with an older Rove sends its results together at the end and searches on after **Stop** until it finishes or its 30 seconds are up.

## Edit a file

Open a text file and press **Edit** (on a phone, **More** > **Edit**). Code is coloured by file type, and the editor opens where you were reading. What you type is saved after a short pause, or at once with `ctrl+s` (`cmd+s` on macOS); **View** goes back. `ctrl+f` (`cmd+f`) finds and replaces, and `ctrl+z` (`cmd+z`) undoes. On a phone, undo, redo and find are in the bar at the bottom.

- Line endings (also mixed ones), text encoding marks, a missing last newline and the file's permissions stay as they were.
- Undo still works after you switch to **View** and back or open another file, until the page is reloaded. It takes back your own edits only, not what an agent changed in the meantime.
- Select lines and press **Quote** to put them in the message box with the file's path and line numbers.
- If you close the file before its text could be saved (no connection, or the file changed on disk), a notice says so. Open the file for editing again in the same browser to get the text back.
- Text that is not saved yet is also kept in the browser while you type, not only when you pause. If the page crashes, open the file for editing again: at most about the last second of typing is missing, or two seconds in a text over a million characters. In a text of several million characters it is up to 3.5 seconds. Letters an input method has not committed are not kept. If the file is still as it was when you started typing, the text is saved by itself; if it changed, nothing is written and the bar below asks.
- When an agent changes the file while you have unsaved text, nothing is overwritten: a bar offers **Compare**, **Reload from disk**, **Overwrite** and **Keep my edits**, as for [project docs](WEB-DOCS.md#let-an-agent-edit-it).
- If another program saves twice in the same instant as you, the second text stays in the file and the first goes to a copy next to it, such as `notes.rove-1a2b3c4d.md`. The bar names it.
- A read-only file of yours is saved like any other and stays read-only; a notice says so once. If your account may not write a file, the reason is shown and your text stays.
- A save replaces the file, so another hard link to it keeps the old text, and extended attributes (Finder tags on macOS) are lost. A program that holds the file open and goes on writing, such as a log, writes to the old copy.
- A file outside the session can be edited too, if your account on that computer may write it.
- Over the relay, only common languages are coloured, to keep the page small to download. Other files are edited as plain text.
- A file that is not UTF-8 asks for its encoding first (GBK, Big5, Shift JIS, EUC-KR, Windows-1252 or UTF-16) and is saved in it. It opens only when a save would leave the text you did not touch byte for byte the same. If you type a character the encoding lacks, nothing is written and the line at the top names it.
- A text over 4 MB is saved three seconds after you stop typing. If the browser has no room left for unsaved text, the line at the top says **Not stored yet** until it is saved or there is room. Safari on an iPhone does not ask before it reloads a page, so copy the text first. Safari may also close a page without asking while the page is busy.
- If you close the page right after typing, the text is stored without a question while it fits in the browser's small storage: about 5 million characters, or 2.6 million in Safari, shared by everything Rove keeps there. While a save is on its way or the connection is down, it can ask for a shorter text too. A longer text makes the browser ask first. If you leave anyway, the last few seconds of typing can be missing.
- Unsaved text of a large file that nobody opens again is removed from the browser after 30 days.
- A file over 1 million characters that keeps changing, such as a log, is read again every few seconds to once a minute: the larger the file or the slower the connection, the longer the wait.
- Files over 50 MB and files of an `ssh://` project cannot be edited here. On another computer with an older Rove the limit is 4 MB, in UTF-8.

People you [share a session with](SHARING.md) cannot list, search, open or change files.
