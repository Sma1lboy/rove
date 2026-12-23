# Find and open files

Open **Files** in the side panel of a session. The box at the top searches the text of its files, and the button beside it opens a file by name. On a phone, both are in the **Files** view.

## Open a file by name

Press `ctrl+a` `g` (**PROPOSED**; `cmd+p` in Rove Desktop on macOS) or the button beside the search box.

| Type | What happens |
|---|---|
| nothing | Files you opened last, then files the session changed |
| `retry` or `chrg retry` | Files whose name or path matches; letters may be skipped, and a match in the name comes first |
| `src/db.ts:42` | Opens the file at line 42 |
| `~/`, `/` or `../` | Lists that folder; `enter` or `tab` goes into a folder |

A file outside the session opens the same way, if your account on that computer can read it.

## Search text

Type in the box, or press `ctrl+a` `shift+f` (**PROPOSED**; `cmd+shift+f` in Rove Desktop on macOS). Results are grouped by file and appear while the search runs. Click one to open the file at that line, or use `↑`, `↓` and `enter`. `esc` clears the search.

- **Match case**, **Whole word** and **Regex** (Perl style, or POSIX extended when your Git was built without it) sit under the box.
- **This session** picks another folder to search, inside or outside the session.
- Files that Git ignores are left out.
- **Stop** keeps what was found so far. Typing on, clearing the box or leaving the view ends the search on the computer too.

A search lists at most 2,000 matching lines, 100 per file, and ends after 30 seconds. Two searches run at once; a third waits.

For a session on another computer, the search runs there and its results arrive together at the end. **Stop** drops them, but the search over there runs on until it finishes or its 30 seconds are up.

People you [share a session with](SHARING.md) cannot list, search or open files.
