# Let an agent drive the browser

`rove api web nav <url>` shows a page to you in Rove Desktop and in Rove Web. Everything else here is Rove Desktop only.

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

## What you see while the agent works

On a tab you can see, the agent has its own pointer. It moves to each thing before it clicks, types, uploads or chooses, and a small pill at the bottom of the page says what it is doing, with **Take control** beside it. Between actions the pointer leaves and the pill shrinks to a small **Agent has control** mark; click the mark to get **Take control** back. The mark leaves after ten seconds of quiet. A key press shows the key beside the pointer before it is sent. When the page changes under the pointer, the pointer leaves at once. The pill keeps clear of the pointer, the field you are typing in and the page's own notices: it moves to the top or shrinks to the mark in a corner. When the agent hands the tab to you with a reason, the pill turns amber, says **Your turn** with the reason, and has **Done, hand back**; a reason longer than four lines gets **Show all**. When a step fails, it says **Agent stopped** and why in plain words; hover it for the exact error.

The pointer and the pill are drawn over the page, not in it. The page cannot read them, they move nothing in it, and they are not in `snap`, `eval` or `screenshot`. Moving the pointer adds up to 0.5 s to a step on its own and under 0.2 s to each step of a batch. A tab you do not see, a hidden window, and a system set to reduce motion skip the movement and wait for nothing.

When you own a tab, mutating agent actions refuse with `OWNER_HUMAN` unless `--force` is passed. **Take control** also stops a step that is already on its way: ownership is checked again after the pointer arrives and before each try at the click or key, so the page gets nothing and the batch ends with `OWNER_HUMAN`. In the toolbar, the same handoff is the **Agent | Me** switch. The full action list is in [Desktop app](DESKTOP.md) and [Drive sessions](API-DRIVE.md).
