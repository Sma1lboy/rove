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

## Forms, files and sign-in windows

Several steps go in one `web batch`. A step that has no effect is an error, not `ok`.

```bash
rove api web batch '[{"action":"fill","ref":"@e2","value":"hello"},{"action":"click","ref":"@e3"}]'
rove api web batch '[{"action":"upload","ref":"@e5","files":["dist/extension.zip"]}]'
```

- **`upload`** takes the button or file field you would press, and the files on this computer. No system file dialog opens. A plain `click` on such a button fails and says to use `upload`. An agent you run here can upload any file your account can read, after which the site has it; MCP clients in `standard` or `readonly` mode, and other computers that may not use your terminals, cannot upload.
- **`select`** works on a real `<select>`, by value or by label. A dropdown the page draws itself needs a `click` to open it and a `click` on the option.
- **`check`** sets a checkbox, switch or radio button, drawn ones included, and does nothing when it is already right.
- **A window the page opens**, such as "Sign in again", becomes a tab of its own beside the page and can report back to it. It belongs to whoever owned the page. The batch reply lists it under `opened`, and commands without `--id` go to it until it closes; then they go back to the page. A page can have five such tabs open. Hand over that tab alone for a passkey or a code: the agent keeps the page behind it.

`snap` does not list what is inside an iframe. A `click` on the iframe itself presses its middle, once.

All of this also works in a tab you do not see, or with the Rove window hidden.

When you own a tab, mutating agent actions refuse with `OWNER_HUMAN` unless `--force` is passed. In the toolbar, the same handoff is **Hand to agent** and **Agent · Take control**. The full action list is in [Desktop app](DESKTOP.md) and [Drive sessions](API-DRIVE.md).
