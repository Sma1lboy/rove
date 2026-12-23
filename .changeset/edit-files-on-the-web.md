---
"@sma1lboy/rove": patch
---

[web][cli] Files can be edited in the side panel. Open a text file and press **Edit** (on a phone, **More** > **Edit**): code is coloured by file type, `ctrl+f` finds and replaces, and what you type is saved after a short pause with the file's own line endings and permissions. If an agent changed the file in the meantime, nothing is overwritten until you choose to compare, reload, overwrite or keep your text. Select lines and press **Quote** to put them in the message box. `rove api worktree-text` and `worktree-write` do the same from a shell.
