# Let an agent drive the browser

Rove Desktop only.

**An agent driving a tab uses your logins on that site.** Hand over a tab only when you want the agent to act there.

```bash
rove api web tab list
rove api web snap --interactive
rove api web tab handoff b-1
```

In the toolbar, the same handoff is **Hand to agent** and **Agent · Take control**. The full action list is in [Desktop app](DESKTOP.md).
