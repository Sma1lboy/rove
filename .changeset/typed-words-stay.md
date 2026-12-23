---
"@sma1lboy/rove": patch
---

[web][tui] Text you typed is no longer lost when a form closes. Press Escape, click outside, switch sessions, reload the page or restart the TUI, and a new session, fork, handoff, routine, bot, role, Kanban story, review note or feedback form opens again with your words in it. Each form keeps its own text, so nothing turns up in another session or question. A failed send keeps the text; a sent one clears it. In the browser, Cancel drops the text and offers Restore. A notice no longer covers the buttons of the form you are filling in. In the TUI, pressing Enter right after typing a first message no longer starts the session without it.
