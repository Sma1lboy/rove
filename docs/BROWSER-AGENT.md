# Let an agent drive the browser

Rove Desktop only.

**An agent driving a tab uses your logins on that site.** Hand over a tab only when you want the agent to act there.

![In Rove Desktop, you sign in on the native Chromium tab, hand it to the agent with zero reload so it drives over local IPC, then take control back](assets/clients/browser-agent-handoff.svg)

```bash
rove api web nav http://localhost:5173          # open/reuse session tab and reveal once (--background stays hidden)
rove api web snap --interactive
rove api web screenshot                         # capture PNG for visual inspection
rove api web tab list
rove api web tab focus                          # optional --id defaults to the session's active tab
rove api web handoff --owner human --reason "Complete 2FA login"
```

When you own a tab, mutating agent actions refuse with `OWNER_HUMAN` unless `--force` is passed. In the toolbar, the same handoff is **Hand to agent** and **Agent · Take control**. The full action list is in [Desktop app](DESKTOP.md) and [Drive sessions](API-DRIVE.md).
