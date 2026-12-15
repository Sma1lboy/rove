---
"@sma1lboy/rove": patch
---

[tui] Opening a binary file from the diff preview with `o`, and the release page from the update page with `r`, now works on WSL the same way opening a file from the Files pane already did. The update page says it could not open the release page when nothing could open it, where it used to say it opened. A WSL setup without wslview or wslpath no longer crashes Rove when you open a file, and other Unix systems such as FreeBSD open files with xdg-open.
