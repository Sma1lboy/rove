# E2B sandbox

Run a session's files and commands inside an [E2B](https://e2b.dev) cloud sandbox while the agent runs locally. Multiple sessions can share one sandbox.

![Multiple local sessions share one E2B cloud sandbox for files and commands, and billing stops when the sandbox closes with its session or after 1 hour idle](assets/automation/machines-sandbox.svg)

**E2B sandboxes incur cloud usage charges until closed.** A sandbox opened with a session (`add --sandbox e2b`, or **New E2B sandbox** in the web composer) belongs to that session: deleting or archiving the session closes the sandbox, and other sessions working in it lose their workspace. Deleting or archiving those other sessions leaves it open. A sandbox opened on its own (`rove machine sandbox new e2b`) has no owner and closes when its last session is deleted. Any sandbox also closes after 1 hour idle (Hobby caps at 1 hour; Pro allows 24 hours) or when closed manually. Rove closes it through E2B even if the sandbox stopped answering. If E2B refuses the kill, the Machines dialog marks the sandbox as possibly still running until you close it there or in the E2B dashboard.

## Connect E2B

Paste your API key in **Connectors → E2B**, set `E2B_API_KEY` (or `~/.env`), or run:

```bash
rove machine sandbox login e2b
```

Keys are verified and saved to `~/.rove/e2b.json` (mode `0600`). **Disconnect** in Connectors → E2B forgets the saved key. It refuses while a sandbox is open, because Rove needs the key to reach and close it.

**GitHub token opt-in:** by default, sandboxes receive no GitHub token (only public repos clone). Allowing it passes your `gh auth token` as `GH_TOKEN` into new sandboxes, where anyone with sandbox access can read it. Toggle with `rove machine sandbox github allow` or `deny`.

## Open, use, and close

```bash
rove machine sandbox new e2b          # prints alias, e.g. e2b-i8f3k2ab
rove api add --workspace-on e2b-i8f3k2ab --clone --repo sma1lboy/rove --prompt "fix the flaky test"
rove api add --sandbox e2b --repo sma1lboy/rove --prompt "update the docs"   # opens a new sandbox
rove machine sandbox list
rove machine sandbox close e2b-i8f3k2ab
```

Opening a sandbox takes 30–45 seconds (Debian, 2 cores, ~470 MB RAM, installs Rove `next`). Three sessions and a shell tab use about 125 MB of that. A sandbox that stops answering shows as offline in the Machines dialog. Closing a sandbox deletes everything left inside it. In the web composer, pick **New E2B sandbox** from the machine chip or close it from the Machines dialog. Start session there returns at once: the session waits under **Starting** at the top of the session list, its page shows each step (opening the sandbox, installing Rove, cloning), and the composer is free for the next session. When it is ready the row becomes the session and the first message goes in. A start that fails stays there with the reason, **Retry** and **Remove**; **Remove** on a starting row closes its sandbox. The Rove daemon keeps these rows, so a page reload shows them, and a daemon restart starts an unfinished one again. A clone on another machine from the composer starts the same way, and so does a repo that is not on this computer (`owner/name` or a URL): the daemon clones it into `~/.rove/repos/<host>/<owner>/<name>` with git's progress on the row's page, then starts the session there. **Remove** stops that clone and leaves no folder behind. A Shell start still waits for its clone. `rove api add --sandbox e2b` still waits until the session exists.

Not supported yet: sandbox snapshots/pause, other providers, `rove machine mcp`, and the TUI new-session machine picker.
