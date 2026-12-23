---
"@sma1lboy/rove": patch
---

[web][tui] Very large changes can be reviewed without missing files. The view of all changes now lists every new file (it silently stopped at 200), shows a large text file as too large with its line counts instead of calling it binary, and works in a repository with no commits yet. Renames, permission changes, submodules and nested repositories say what they are. On the web, comments on files with spaces, Chinese or other special characters in their names reach the agent with the right file name, and searching to the end of a very long diff no longer freezes the page.
