---
"@sma1lboy/rove": patch
---

[web] A theme package can now redraw the phone layout too. Six new slots: a bar above both panes (`phone.topBar`), the line above the session list (`phone.listHeader`), the list's group headers and session rows (`phone.groupHeader`, `phone.row`, which keep the swipe actions), the bar over an open session (`phone.sessionHeader`) and the bar at the bottom (`phone.tabs`). They carry the pane on screen and the ways to switch it, and a package can add a tab of its own with `onPackageView`. The example packages zen, receipt, subway and swimlane now draw their phone designs. With no package active the phone looks as before.
