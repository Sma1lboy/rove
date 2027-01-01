# Panes, the side panel and row labels

Showing something to the user inside Rove.

## Terminal panes

Split the workspace terminal the user is watching (tmux-style) or open a
separate command tab — the attached TUI performs it, so this is a no-op
headless:

```bash
# Split the focused tab; the pane runs the command through your login
# shell's `-ilc` (so it sees the same rc-exported PATH the engine tab does)
# and closes when it exits. Omit --command for an interactive shell.
rove api pane-open --command "btop"
rove api pane-open --direction down --command "watch -n1 git status -sb"
rove api pane-open --placement tab --title logs --command "tail -f app.log"

# Close panes you opened, by their --title (engine panes are never closed).
rove api pane-close --title logs

# Close one whole Terminal Tab by the id from `get-task .tabs[]`.
# This works with or without an attached TUI.
rove api tab-close --task-id <id> --tab tab-3

# Reopen a tab whose session is gone (dead, restored, or lost with a PTY
# host restart): resumes its recorded conversation, never replays a prompt.
# A running tab is left alone; add --restart-exited to also relaunch one whose
# engine exited into its fallback shell (`get-task .tabs[].engineAlive` false).
rove api tab-revive --task-id <id> --tab tab-3

# Toast a one-liner in every attached Rove UI — surface "done / needs input /
# error" moments without touching any session (kinds get severity styling).
rove api notify --title "build green, artifacts in dist/" --kind done
# Reach the owner's phone while they are away (Web Push; titled by --source or
# the calling session; 6 per sender / 20 total per hour, then pushed:false).
rove api notify --title "Daily report ready" --body "3 PRs wait on you" --push
```

Defaults: the caller's own task (`$ROVE_TASK_ID`, then the active task),
`--placement split`, `--direction right`. Alternate right/down to build a
grid; screen size bounds splitting — a split that would shrink any pane
below the minimum usable size (20×6 cells) falls back to a tab.
Panes land in the USER'S live workspace — open them when asked (monitors,
logs, dashboards), don't scatter panes for work `add` should own.

## Browser

Use Rove's side-panel Browser whenever the user is watching or should see a
live page, instead of spawning a detached headless browser:

- **Proactively open Rove Browser when**:
  - You started or edited a **localhost dev server / frontend / UI** and want
    to verify it or let the user see the result live (`rove api ports` finds
    active listeners).
  - The user asks to **open, check, preview, or debug** a URL, localhost port,
    docs page, or dashboard.
  - A workflow needs **persistent logins, 2FA/CAPTCHA handoff, or visual
    Pick element / Mark up** in Rove Desktop.
- **Skip Rove Browser for**: pure JSON/REST probes (`curl`), bulk headless
  scraping, or automated E2E test suites.

`rove api web nav <url>` opens the page wherever the user has Rove, and `note`
in the reply says what happened. A session nobody is looking at keeps the page
and opens it when the user comes to it, so `open`, `xdg-open` or `start` is
never a fallback. On a phone nothing opens over the chat: your step becomes a
button there, and one tap shows the page. Tell the user what `note` says.

## Rove Desktop: `rove api web`

In `rove-desktop` (Electron), the side-panel Browser is a native Chromium
`WebContentsView` with persistent logins and no iframe blocking. One command
opens/reuses your task's tab and auto-reveals the panel once (unless the user
collapsed it; pass `--background` for silent checks):

```bash
rove api web nav http://localhost:5173          # open/reuse task tab + reveal once
rove api web nav https://example.com --background
rove api web snap --interactive                 # compact @eN refs for clicking/filling
rove api web batch '[{"action":"fill","ref":"@e2","value":"hello"},{"action":"click","ref":"@e3"}]'
rove api web screenshot                         # save PNG for visual/CSS inspection or PRs
rove api web eval "document.title"
rove api web fetch https://api.example.com/me
rove api web tab focus                          # optional --id defaults to task's active tab
rove api web tab close                          # optional --id defaults to task's active tab
rove api web handoff --owner human --reason "Complete 2FA login"
```

- **Reuse the task tab**: call `web nav <url>` in place instead of spawning a
  new tab per route; combine multi-step clicks/fills into one `web batch`.
- **Files**: `{"action":"upload","ref":"@e5","files":["dist/app.zip"]}` on the
  button or field that asks for a file; a plain `click` there fails. Upload only
  what the user asked to send.
- **Sign-in windows** open as their own tab, listed in the reply's `opened`.
  Commands without `--id` go to it until it closes, then to the page again.
- A step without effect fails: `select` only fits a real `<select>`; for a drawn
  dropdown, `click` it and `click` the option.
- **Respect human control**: if the user owns the tab, mutating actions refuse
  with `OWNER_HUMAN` unless you pass `--force`. For login/2FA/CAPTCHA, run
  `web handoff --owner human --reason "…"` and pause for the user.
- **Screenshots on demand**: when the user is watching live, don't spam
  screenshots — use `web screenshot [--out PATH]` when inspecting layout/CSS or
  saving an artifact.
- Only `web nav <url>` works without `rove-desktop`; the rest fails with
  `DESKTOP_UNAVAILABLE`.

## Files and diffs: `panel-show` and `viewers`

`panel-show` opens a file or diff the same way (no `viewers` pre-flight needed):

```bash
rove api panel-show --view browser --path site/index.html
rove api panel-show --view files --path src/server.ts
rove api panel-show --view diff
rove api viewers --task-id <id>
# {"viewers":[{"viewer":"bridge-1","surface":"web","taskId":"…","panel":true,
#   "panelOpen":false,"narrow":false,"local":true,"nativeBrowser":true,"localProxy":true}]}
```

- `surface` is `tui`, `web` or `phone`; `panel: true` only on a web page with
  a side panel (desktop width). `shown: 0` means nobody sees it yet: `note`
  says when it opens. `phones` counts the phones that have the session open: say
  that the page is one tap away in the chat, not that it is open. Name the URL or
  path in your reply too.
- `url.via: "proxy"` means remote viewers reach `http://localhost:<port>` over
  Rove's local port proxy (`localProxy: true`); `url.via: "native"` means Rove
  Desktop (`nativeBrowser: true`) renders external sites natively with no iframe
  blocking. If `url.reachable: false` or `url.frameable: false`, share the link
  in text.
- Plain HTML files need no server: `--view browser --path <file or folder>` shows them. Start one
  only for a project that needs it (a build, `fetch`, module imports, a CDN).
- `--path` lies inside the task's worktree, relative or absolute, with no `..`. A page or file in
  another session's worktree or project opens too, by its absolute path (not in `--view diff`):
  show it there, without a copy. `--url` is
  `http(s)` only (plain `http` is framed for localhost unless viewed in Rove
  Desktop). Task defaults to `$ROVE_TASK_ID`, then the active task. Open files
  or diffs when it helps what the human is doing, not for every file you touch.

## A label on a task's row

Asked to show something on a task's row in the task list ("label this task
with what it is doing"), write a row token. `--keep` makes it stay, daemon
restarts included, until you replace or clear it:

```bash
rove api row-token --task-id <id> --key doing --text "refactoring login" --keep
rove api row-token --task-id <id> --key doing --clear
```

24 characters, two `--key` slots per task. Without `--keep` the label fades
after `--ttl` seconds (default 60): use that for state that is only true while
you are running.
