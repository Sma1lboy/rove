# Mod process

A `[process]` is a long-lived process that draws native UI **element trees** simultaneously in both the TUI and web client. Pick a process over `[[pages]]` whenever your UI must work in the browser too.

![The built-in Kanban mod selected in the sidebar rail with its Backlog, In progress, Parked, and Done board open in the workspace](assets/reference/mods-panel.png)

```ts
import { Box, Button, Text, runMod } from "@sma1lboy/rove-mod-sdk"

const mod = runMod()
let count = 0
function draw(): void {
  mod.pane("main", "Counter", Box({
    direction: "row",
    gap: 2,
    children: [
      Text({ text: `Count: ${count}`, bold: true }),
      Button({ key: "inc", label: "+1", tone: "success", onPress: () => { count++; draw() } }),
    ],
  }))
}
draw()
```

Call `mod.pane(id, title, tree)` to draw or update, `mod.close(id)` to close, and `mod.on(event, fn)` to receive mod events. While any pane is open, the mod appears in the sidebar rail under its manifest `name`.

| Element | Props |
|---|---|
| `box` | `direction` (`row`/`column`), `gap`, `padding` (`0`–`3`), `border`, `grow`, `tint`, `children` |
| `text` | `text`, `tone`, `bold`, `small`, `chip` |
| `button` | `key` (unique), `label` (≤40 chars), `tone` |
| `input` | `key` (unique), `placeholder`, `value` (Enter submits and clears) |
| `menu` | `key`, `label`, `items` of `{key, label, checked?, disabled?}`, optional `other` with `{key, label, placeholder?}` |

Use a menu to keep choices off the board until needed. Import `Menu` from `@sma1lboy/rove-mod-sdk` and redraw when the selection changes.

```ts
Menu({
  key: "model", label: model,
  items: [{ key: "fast", label: "Fast", checked: model === "Fast", onPress: () => choose("Fast") }],
  other: { key: "custom", label: "Other…", placeholder: "Model ID", onSubmit: choose },
})
```

Opening and dismissing a menu are local. A choice sends `press` with the item's key. Enter in the custom field sends `submit` with the `other` key and value. Disabled items and the trigger send nothing. Give every trigger, item and custom field a unique key across the tree. Triggers count toward the element limit. All menus in a tree share a separate limit of 1,024 entries, including custom fields. Include at least one item or a custom field. Labels are 1–40 characters and placeholders and submissions are at most 4,000.

| Inline buttons | Popup menu |
|---|---|
| ![Inline choices](assets/reference/mod-inline.png) | ![Menu over the board](assets/reference/mod-menu.png) |

- **Limits:** max 8 panes per mod, max 400 elements per tree, max depth 12. Invalid trees keep the last valid frame and log errors to `rove mod log <id>`.
- **Raw stdio protocol (any language):** write JSON lines to stdout (`pane`, `close`, `subscribe`), read JSON lines from stdin (`press`, `submit`, `event`), and log diagnostics to stderr.
- **Lifecycle:** a crashed process restarts with 1 s–30 s backoff; saving the entry file named in `command` restarts it within a second.
