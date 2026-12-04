# Themes

A **theme** is one JSON file of colors. A **theme package** is a folder that adds layout rules, slot layouts, and custom React components. Both live in `~/.rove/themes/` and appear in the same picker.

| Capability | TUI | Web and Desktop |
|---|---|---|
| Colors (`defs`, `theme`) | Yes | Yes |
| `fontFamily` | No (terminal owns font) | Yes |
| `engineColors` | No | Yes |
| `layout` (frame, gaps, radii, density, status bar) | No | Yes |
| `slots` (fields, trees, components) | No | Yes |

## Quick start

Switch themes in **Settings → Appearance** (separate picks for light and dark mode, saved as `theme.light` and `theme.dark`), or from the CLI:

```bash
rove theme list
rove theme use tokyonight
rove theme import ghostty
rove theme add https://rove.run/themes/gruvbox.json --use
```

Rove bundles four themes: `claude` (default), `conductor`, `skylight`, and `tokyonight`. Ten more themes and seven packages are hosted at [rove.run/themes](https://rove.run/themes).

You can also ask any agent with the Rove skill (for example, "make Rove look like a paper notebook"), or click **Make one with an agent** in web Settings → Appearance. The agent writes the theme and runs `rove theme add --use`.

## JSON shape

A plain theme is a JSON file at `~/.rove/themes/<name>.json` with `theme` (required) and optional `mode`, `defs`, `fontFamily`, and `$schema`:

```json
{
  "$schema": "https://raw.githubusercontent.com/sma1lboy/rove/main/packages/rove/src/tui/context/theme/theme.schema.json",
  "fontFamily": "JetBrains Mono",
  "defs": { "brand": "#cc785c" },
  "theme": {
    "background": "#141413",
    "text": "#eae7df",
    "cursor": "#cc785c",
    "primary": "brand",
    "accent": { "dark": "#cc785c", "light": "#c96442" }
  }
}
```

- **`defs`**: named hex colors referenced by `theme` entries.
- **`theme`**: slot colors as hex (`#abc`, `#aabbcc`, `#aabbccdd`), a `defs` key, or `{ dark, light }`. Missing slots inherit sensible fallbacks.
- **`mode`**: `"dark"` or `"light"` for single-mode themes. Omit to support both modes.
- **`fontFamily`**: monospace font applied in web and Desktop (ignored by TUI and mobile).

Start from [`claude.json`](../packages/rove-core/src/theme/claude.json) to see every slot. A user theme with the same name as a bundled theme overrides it.

## Theme packages

A theme package is a directory under `~/.rove/themes/<name>/` (overrides `<name>.json` on collision):

```text
~/.rove/themes/ticket-cards/
├── theme.json
└── components/
    ├── TicketRow.tsx
    └── StatusStrip.tsx
```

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

### Layout options

| Key | Values |
|---|---|
| `frame` | `"flush"` (default) or `"cards"` |
| `paneGap`, `shellPadding` | `0`–`32` px |
| `radius` / `radiusSm` / `radiusXs` | `0`–`24` / `0`–`20` / `0`–`16` px |
| `density` | `"compact"`, `"comfortable"`, `"spacious"` |
| `railWidth` / `panelWidth` | `180`–`420` / `280`–`900` px |
| `borderStyle` | `"hairline"`, `"solid"`, `"none"` |
| `statusBar` | `"auto"` (disconnect only), `"always"`, `"hidden"` |

Dragged column widths always take precedence over `railWidth` and `panelWidth`.

### Slots

Each entry under `slots.<id>` uses one of:

- **Field layout:** `fields`, `secondaryFields`, `surface` (`"paper"`, `"sidebar"`, `"surface"`, `"inset"`, `"accentSoft"`, `"engineTint"`), and `variant` (`"default"`, `"card"`, `"compact"`, `"pill"`, `"minimal"`).
- **Element tree:** `tree` using the [Mods](PLUGIN-AUTHORING.md#mods) vocabulary (`box`, `text`, `button`, `input`) with `{{field}}` placeholders.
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
| `session.header` | Session tab bar and panel buttons |
| `session.body` | Center column (`defaultNode` is the terminal) |
| `session.footer` | Strip under terminal (empty by default) |
| `panel.frame` | Entire right column (stays open when filled) |
| `panel.tabs` | Right side-panel tab strip |
| `panel.section` | Right side-panel inspector body |
| `package.view` | Session-free center view driven by `packageView` |
| `status.bar` | Footer bar below terminal |

**Phone note:** theme packages are desktop-only for now. Under 560 px wide, Rove uses its built-in phone layout with the package's colors. `phone.*` slots validate but are ignored.

### Components and data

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

### Built-in controls and styling hooks

Packages must use Rove's controls from `ui` in `@rove/theme` for user input and session views. **Packages containing raw `<input>`, `<textarea>`, or `contenteditable` elements are rejected at load time.**

| Control | Purpose | Key props |
|---|---|---|
| `ui.Composer` | Session prompt box (paste images, dictation, IME, drafts) | `taskId`, `placeholder`, `sendLabel` |
| `ui.SearchField` | Single-line search (`esc` clears) | `value`, `onChange`, `placeholder` |
| `ui.Terminal` | Session terminal (inside `session.body` only) | None |
| `ui.Transcript` | Live conversation view | `taskId`, `show` (`thinking`, `output`, `duration`, `edits`, `open`) |
| `ui.Decision` | Decision option buttons or text reply | `decision`, `sendLabel` |

Style regions and controls via CSS attributes: `[data-tp-pack="<name>"]`, `[data-tp-region="rail"|"workspace"|"panel"]`, `[data-tp-part="..."]` (such as `composer-row`, `search`, `transcript`, `entry`, `tool`, `decision`), and `--tp-engine-color`.

### Broken packages

- Invalid `theme.json` or missing component: all clients fall back to the default theme; Settings and `rove theme list` show the error.
- Component compile error: colors stay active while layout falls back to built-in.
- Runtime render error: only that slot falls back to built-in.

### Examples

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

## CLI

```bash
rove theme list                                        # list bundled and user themes
rove theme use claude                                  # switch theme across open clients
rove theme add ./my-theme.json --name darkside --use   # install JSON, scheme, folder, or bundle
rove theme add ./ticket-cards --force --use            # compile and overwrite package
rove theme import --list                               # inspect detected terminal configs
rove theme import ghostty --no-use                     # import without switching
rove theme remove darkside                             # remove a user theme or package
```

`add --use`, `import`, and `use` redraw open TUI and web clients within a second without restarting.

## Import from your terminal

Rove reads colors and `fontFamily` directly from local terminal configs without running Lua or launching the terminal:

| Terminal | Config files read |
|---|---|
| **Ghostty** | `~/.config/ghostty/config`, `config.ghostty`, macOS Application Support |
| **Kitty** | `~/.config/kitty/kitty.conf`, `current-theme.conf` |
| **Alacritty** | `~/.config/alacritty/alacritty.toml`, `~/.alacritty.toml`, Windows `%APPDATA%` |
| **WezTerm** | `~/.wezterm.lua`, `~/.config/wezterm/wezterm.lua` |

Import via `rove theme import [ghostty|kitty|alacritty|wezterm]`, `rove api theme-import --terminal <name>`, TUI **Settings → General → Appearance → Theme**, or web **Settings → Appearance → Theme → From your terminals**.

`rove theme add <path>` also imports standalone Ghostty, Kitty, Alacritty TOML, WezTerm, or Xresources files (requiring at least `background` and `foreground`).

## Hosted themes and sharing

Ten additional themes are hosted at `rove.run/themes`: `catppuccin`, `dracula`, `everforest`, `gruvbox`, `kanagawa`, `nord`, `opencode`, `osaka-jade`, `rose-pine`, `solarized`.

```bash
rove theme add https://rove.run/themes/gruvbox.json --use
rove theme add https://rove.run/themes/zen.package.json --use
```

Web Settings → Appearance lists hosted themes and packages (`pkg`) with hover preview and one-click install. To share your own plain theme, push the JSON to GitHub and share `rove theme add <raw-url>`.

To host a theme package as a single file, wrap it in a **package bundle** (max 64 files, 1 MB total; all files under `components/`):

```json
{
  "rovePackage": 1,
  "name": "receipt",
  "theme": { "description": "…", "defs": {}, "theme": {}, "slots": {} },
  "files": { "components/LineItem.tsx": "import React from \"react\"\n…" }
}
```

## Troubleshooting

- **Theme missing:** check `rove theme list` for the directory path and `.json` extension.
- **Terminal config not detected:** run `rove theme import --list`; configs need at least `background` and `foreground`.
- **Theme marked `[broken]`:** `rove theme list` and `rove doctor` print the exact rejection reason.

## See also

- [Configuration](CONFIGURATION.md)
- [Web client](WEB.md)
- [Plugin authoring](PLUGIN-AUTHORING.md)
