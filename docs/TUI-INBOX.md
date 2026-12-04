# Inbox

Press `ctrl+a` `i` to open the Inbox, or `F7` from anywhere to jump straight to the next pending item.

![The Inbox modal listing an ATTENTION decision-needed item above RECENT tabs](assets/sessions/tui-inbox.png)

- **ATTENTION:** blocked items first (permission prompts, rate limits with auto-resume time, errors, dead engines, missing reports, failing routines), then finished turns, oldest first.
- **RECENT:** recently visited tabs for quick jumping.

Press `enter` to open and clear the item, `d` to clear without opening, or `D` to clear all ATTENTION rows. Visiting a tab clears its item automatically.

**Decisions:** sessions waiting on `rove api gate-raise` show as `decision needed` and clear only when answered (`enter` opens the choice/note dialog) or withdrawn (`d` / `rove api gate-withdraw`).
