# Inbox

Press `ctrl+a` `i` to open the Inbox. `F7` jumps to the next active item.

![The Inbox modal with a decision, an exception and a turn ready for review](assets/sessions/tui-inbox-triage.png)

Web and TUI show decisions and permission prompts first, then exceptions, then finished turns ready for review. Each group starts with its oldest item. The rail counts active items. A dot marks unread items. Recent tabs appear below pending items. When the session reported its work, its row shows the report's first line, and how much it changed: its PR's lines (`+42 −3`), or the number of changed files when it has no PR; the web preview of a selected item shows the same.

- Press `enter` to open the session and tab for review, answer a decision or inspect a failed routine. When the prompt is in a split pane, opening the item goes to that pane. Opening marks the item read. It stays pending until handled or superseded by new activity. A bot's reply in its own chat is the exception: it leaves the Inbox as soon as that chat is on screen, because reading it is all there is to do.
- An item reads "interrupted" when a crash or restart cut a turn off before it finished. Rove continues it by itself after about ten seconds ([when it does not](SESSIONS-RESUME.md)). For the ones it left, the web Inbox continues all of them at once; from a shell, run `rove api interrupted-resume --all`.
- After a daemon restart the sidebar shows again what the Inbox still holds: a question, an error or a limit whose engine is still running. Handled items stay quiet, and nothing alerts twice.
- Press `d` to mark one item handled. `D` handles active items together. Both leave decision gates and pending answer deliveries intact. Answer a gate in its dialog, skip it there with the last row, or explicitly withdraw it with `rove api gate-withdraw`. A skipped question counts as no option picked, and a permission prompt cannot be skipped.
- Press `s` to move an item to Later or return it to its group. Later stays visible across restarts, outside the rail count, `F7` cycle and bulk handling. Gates stay in Decisions.

An answer that is still waiting shows why on its Inbox row. If the session is busy, the answer follows the turn. Send or clear a draft, or make your own choice in the terminal menu, and the answer follows automatically. For a failed delivery, Enter opens **Open session** and **Send again**. A session you closed or archived stays closed until you reopen it.

The daemon stores read and Later status in `attention-inbox.json` and the gate read flag in `gates.json`. Web and TUI send `attention.update` with the episode key or gate ID and original timestamp. A stale action cannot handle a newer episode on that tab. Reports and routine failures have separate keys. Reading a missing report leaves the delivery blocked.
