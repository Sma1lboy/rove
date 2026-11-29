---
"@sma1lboy/rove": patch
---

[web] A theme package can now redraw the whole page, not only the session rows. New slots: a bar across the top (`shell.topBar`), the top of the session list (`rail.header`), the centre column (`session.body`, with the terminal still one switch away, and `session.footer` under it), and the whole right column with the package's own tabs (`panel.frame`, width from `layout.panelWidth`). A slot's component can ask for more data with `"data": [...]`: every session, the selected one's conversation with its tool calls, commits with their times, changed files, context use, pull request checks, each engine's usage, and what the recently active sessions did. Rove reads a kind only while the active package asks for it. The four example packages zen, receipt, subway and swimlane are rebuilt on these and now match their designs. With no package active nothing changes.
