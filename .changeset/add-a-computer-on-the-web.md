---
"@sma1lboy/rove": patch
---

[web] Add another computer from the browser: open "Add or manage machines…" in the command palette, in Connectors → Machines, or a new session's machine menu, then pick a host from your SSH config or type its address. Rove shows the machine's key before trusting it, installs or updates Rove there when you press the button, and says what to do when it can't connect. You can also rename and remove machines there. Pushing a session that has several repositories on another machine now pushes all of them and lists each result; before, only the first was pushed.
