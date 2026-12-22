---
"@sma1lboy/rove": patch
---

[cli][web][tui] `rove api spotlight` and `rove api distill-guards` are gone. Instead of mirroring a session into the main checkout, point the tool at the session's own worktree (`rove api get-task` prints its path); instead of `distill-guards`, read past review findings with `rove api outcomes`. A mirror that is running puts your files back when the daemon stops for the update. If the daemon crashed while mirroring, run `rove api spotlight` in that repository: it exits with an error that holds the command to restore your files, which first copies the whole folder next to it. `rove api outcomes --limit 0` now returns every record, as its help says, instead of being refused. If you had turned on **Auto status flow**, whose switch left Settings, turn it off by setting `"experimental.autoStatus"` to `false` in `~/.config/rove/state.json`.
