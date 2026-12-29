# Theme packages

A theme package is a directory under `~/.rove/themes/<name>/` (overrides `<name>.json` on collision):

![A theme package directory under ~/.rove/themes/ overrides a single-file theme JSON with theme.json tokens validated by rove-core and components/*.tsx bundled by rove-bridge, applying colors on TUI and Phone and full layouts plus custom slot components on Web and Desktop](assets/reference/theme-packages-anatomy.svg)

`theme.json` is strictly validated (unknown keys reject the package). Provide either `defs` + `theme` or `"extends": "<name>"`, never both:

```json
{
  "extends": "claude",
  "description": "Floating card panes with engine-tinted session tickets.",
  "author": "you",
  "engineColors": { "claude": "#d97757", "codex": "#5fa8ff", "default": "#7aa2f7" },
  "layout": {
    "frame": "cards",
    "paneGap": 10,
    "shellPadding": 10,
    "radius": 12,
    "density": "comfortable",
    "railWidth": 290,
    "statusBar": "always"
  },
  "slots": {
    "rail.row": { "component": "components/TicketRow.tsx" },
    "status.bar": { "component": "components/StatusStrip.tsx" }
  }
}
```

## Layout options

| Key | Values |
|---|---|
| `frame` | `"flush"` (default) or `"cards"` |
| `paneGap`, `shellPadding` | `0`–`32` px |
| `radius` / `radiusSm` / `radiusXs` | `0`–`24` / `0`–`20` / `0`–`16` px |
| `density` | `"compact"`, `"comfortable"`, `"spacious"` |
| `railWidth` / `panelWidth` | `180`–`420` / `280`–`900` px |
| `borderStyle` | `"hairline"`, `"solid"`, `"none"` |
| `statusBar` | `"auto"` (disconnect only), `"always"`, `"hidden"` |

`radius` rounds cards, dialogs and menus, `radiusSm` rounds buttons, fields and list rows, and `radiusXs` rounds the smallest marks. Leave them out to keep Rove's own shapes: 8px buttons and rows, 12px menus and cards, and on a phone or a touch screen pill buttons, 12px rows, 16px menus and 20px cards.

A dragged session list keeps its width over `railWidth`. `panelWidth` is the starting width of the block a package fills through `panel.frame`, in a session whose blocks were never arranged.

## Slots

Each entry under `slots.<id>` uses one of:

- **Field layout:** `fields`, `secondaryFields`, `surface` (`"paper"`, `"sidebar"`, `"surface"`, `"inset"`, `"accentSoft"`, `"engineTint"`), and `variant` (`"default"`, `"card"`, `"compact"`, `"pill"`, `"minimal"`).
- **Element tree:** `tree` using the [Mod process](MOD-PROCESS.md) vocabulary (`box`, `text`, `button`, `input`, `menu`) with `{{field}}` placeholders.
- **Component:** `component` (path under `components/`, `.tsx`/`.ts`/`.jsx`/`.js`) and optional `export` (default `"default"`).
- **Hidden:** `hidden: true`.

| Slot id | Surface |
|---|---|
| `shell.frame` | Outer frame wrapping rail, workspace, panel, status bar |
| `shell.topBar` | Top bar across all columns (empty by default) |
| `rail.frame` | Sidebar rail container |
| `rail.header` | Top of rail (wordmark, search, page links) |
| `rail.groupHeader` | Workspace or state group header |
| `rail.row` | Session row (`onContextMenu={data.onMenu}` keeps row menu) |
| `rail.footer` | Rail bottom strip (usage and Settings) |
| `session.header` | On a phone, the session tab bar. On a computer, a strip above the session's blocks, drawn only when the package fills it |
| `session.body` | The session itself: its blocks on a computer, its terminal on a phone (`defaultNode`) |
| `session.footer` | Strip under terminal (empty by default) |
| `panel.frame` | On a computer, a tab named after the package in a block on the right; it cannot be closed while filled |
| `panel.tabs` | Phone only: the head of a full-screen view. On a computer a view is a tab of a block |
| `panel.section` | Body of a view (Files, Diff, Context) |
| `package.view` | Session-free center view driven by `packageView` |
| `status.bar` | Footer bar below terminal |

**Phone note:** theme packages are desktop-only for now. Under 560 px wide, Rove uses its built-in phone layout with the package's colors. `phone.*` slots validate but are ignored.

## Components and data

The web bridge bundles package components on demand; hard-refresh the page after editing files. Components receive `{ slot, data, defaultNode, children, spec, tokens, mode, locale }` (`locale` is `"en"` or `"zh"`). Wrap `defaultNode` to augment a slot without rebuilding it.

```tsx
import { ui, useTokens } from "@rove/theme"

export default function InspectorSection({ data, defaultNode }) {
  const tokens = useTokens()
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div style={{ padding: "8px 10px", background: tokens["--inset"], fontFamily: "var(--mono)" }}>
        {data.title} · {data.branch} ({data.statusKind})
      </div>
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>{defaultNode}</div>
    </div>
  )
}
```

Slot data shapes live in [`slots.ts`](../packages/rove-core/src/theme/package/slots.ts). If you replace `rail.header`, render `data.pages` somewhere so users can still reach Routines and other pages.

Request extra live data on a component slot with `"data": ["sessions", "transcript", "checks"]`:

| Data kind | Scope | Contents |
|---|---|---|
| `sessions` | All sessions | Status, branch, engine, diff stats, PR, `onSelect` |
| `commits` | Selected session | Commits ahead of base (`sha`, `subject`, `at`) |
| `files` | Selected session | Changed files vs base (`path`, `status`, `added`, `removed`) |
| `transcript` | Selected session | Messages, reasoning, tool calls (output capped at 4,000 chars) |
| `usage` | All engines | Quota windows (`pct`, `tone`, `resetsAt`) |
| `context` | Selected session | Context window `{ percent, used, window }` or `null` |
| `checks` | Selected session | PR check states (`pass`, `fail`, `pending`, `skipped`) |
| `activity` | Recent 24 sessions | Last 150 tool/engine events per session |
| `decisions` | All sessions | Open `gate-raise` questions with `onAnswer` |

## Built-in controls and styling hooks

Packages must use Rove's controls from `ui` in `@rove/theme` for user input and session views. **Packages containing raw `<input>`, `<textarea>`, or `contenteditable` elements are rejected at load time.**

| Control | Purpose | Key props |
|---|---|---|
| `ui.Composer` | Session prompt box (paste images, dictation, IME, drafts) | `taskId`, `placeholder`, `sendLabel` |
| `ui.SearchField` | Single-line search (`esc` clears) | `value`, `onChange`, `placeholder` |
| `ui.Terminal` | The session as Rove draws it: its blocks on a computer, its terminal on a phone (inside `session.body` only) | None |
| `ui.Transcript` | Live conversation view | `taskId`, `show` (`thinking`, `output`, `duration`, `edits`, `open`) |
| `ui.Decision` | Decision option buttons or text reply | `decision`, `sendLabel` |

Style regions and controls via CSS attributes: `[data-tp-pack="<name>"]`, `[data-tp-region="rail"|"workspace"|"panel"]`, `[data-tp-part="..."]` (such as `composer-row`, `search`, `transcript`, `entry`, `tool`, `decision`), and `--tp-engine-color`.

## Broken packages

- Invalid `theme.json` or missing component: all clients fall back to the default theme; Settings and `rove theme list` show the error.
- Component compile error: colors stay active while layout falls back to built-in.
- Runtime render error: only that slot falls back to built-in.

## Examples

Seven example packages live in `docs/examples/themes/` and are hosted on `rove.run`:

| Package | What it draws |
|---|---|
| [`zen`](./examples/themes/zen/) | Minimal hairline bar, single-line sessions, dry-garden activity panel |
| [`receipt`](./examples/themes/receipt/) | Three card columns; prints selected session as a receipt |
| [`subway`](./examples/themes/subway/) | Line tickets and a subway-map commit graph in right panel |
| [`swimlane`](./examples/themes/swimlane/) | Multi-session tool-call timeline with parent-child arcs |
| [`mahjong`](./examples/themes/mahjong/) | Playable four-player mahjong table in right panel with engine bots |
| [`ticket-cards`](./examples/themes/ticket-cards/) | Floating card panes, engine-tinted rows, status strip |
| [`status-inspector`](./examples/themes/status-inspector/) | Extends `claude` with field-only rows and inspector header |

![zen: a hairline top bar with four state filters, sessions as single lines of type, the conversation as plain type and a dry garden of sessions on the right](assets/themes/zen.png)

![receipt: sessions as tickets, a structured log in the centre and the selected session printed as a receipt](assets/themes/receipt.png)

![subway: line tickets on the left and the selected branch drawn as a subway line with a station per commit](assets/themes/subway.png)

![swimlane: session cards on the left and one time lane per session with a block per tool call](assets/themes/swimlane.png)

![mahjong: jade felt and carved ivory mahjong table in the right panel with local engines seated around the table](assets/themes/mahjong.png)

![ticket-cards: floating card panes with engine-tinted session rows](assets/themes/ticket-cards.png)

![status-inspector: two-line rail rows and a status header above the right panel](assets/themes/status-inspector.png)
