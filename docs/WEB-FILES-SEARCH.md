# Search text in files

Find a word in every file of a session, and open the file at that line.

![Files panel with "wait" in the search box: nine matching lines in four files, grouped by file, with the word marked in each line](assets/clients/web-files-search.png)

1. Open **Files**, or press `ctrl+a` `shift+f` (**PROPOSED**; `cmd+shift+f` in Rove Desktop on macOS).
2. Type in the box at the top. Results appear while the search runs.
3. Click a line, or use `↑`, `↓` and `enter`. `esc` clears the search.

| Under the box | What it does |
|---|---|
| **Match case**, **Whole word** | Narrow the match |
| **Regex** | Read the text as a Perl-style pattern |
| **This session** | Pick another folder, inside or outside the session |
| **Stop** | End the search and keep what was found |

While the list is open it searches again a few seconds after files change. A search you stopped stays as it is.

## What is left out

- Files that Git ignores.
- Files over 128 MB. A line under the box says how many.
- Matches after the first 2,000 lines, or 100 in one file.
- Anything not reached within 30 seconds.

## On another computer

The search runs there and results arrive as they are found. If the connection drops, what was found stays, marked as not finished, with **Search again**.

## See also

- [Find and open files](WEB-FILES.md)
- [Search sessions and conversations](WEB-SEARCH.md)
