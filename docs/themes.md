# Themes

A **theme** is one JSON file of colours. A **theme package** is a theme in a
folder that can also bring layout, slot layouts and custom components. Both live
in `~/.rove/themes/`, share one list of names, and are picked in the same place.
Each client draws the parts it can:

| | TUI | Web and Rove Desktop |
|---|---|---|
| Colours (`defs`, `theme`) | yes | yes |
| `fontFamily` | no, the terminal owns its font | yes |
| `engineColors` | no | yes |
| `layout` (frame, gaps, radii, density, status bar) | no | yes |
| `slots` (field layouts, element trees, components) | no | yes |

The TUI's theme picker marks a package and says its layout and components draw
in the web client.

Rove bundles four themes (`claude`, `conductor`, `skylight`, `tokyonight`) and
ten more are [one command away](#hosted-themes). You can also write your own or
import one from your local terminal emulator.

Any `~/.rove/themes/<name>.json` file or `~/.rove/themes/<name>/theme.json`
[package](#theme-packages) loads at boot and appears in the theme
picker (Settings → General → Appearance → Theme in the TUI, or Settings →
Appearance → Theme in the web client). A user theme with the same name as a
bundled one wins. The web client rereads the directory each time Settings opens,
so a new or edited file shows there without a restart; its **Make one with an
agent** link opens a Scratch session whose agent is asked to write a theme into
this directory (see
[What an agent may edit](./CONFIGURATION.md#what-an-agent-may-edit)).

## JSON shape

A theme is a JSON object with `theme` (required) and optional `defs`,
`fontFamily`, and `$schema` fields:

```json
{
  "$schema": "https://raw.githubusercontent.com/sma1lboy/rove/main/packages/rove/src/tui/context/theme/theme.schema.json",
  "fontFamily": "JetBrains Mono",
  "defs": {
    "brand": "#cc785c"
  },
  "theme": {
    "background": "#141413",
    "text": "#eae7df",
    "cursor": "#cc785c",
    "primary": "brand",
    "accent": { "dark": "#cc785c", "light": "#c96442" }
  }
}
```

- **`defs`** (optional): a palette of named colors that `theme` entries
  can reference by name. Values are hex strings, or references to other
  `defs` keys.
- **`theme`** (required): the slot map. Each value is either a hex
  string (`#abc`, `#aabbcc`, `#aabbccdd`), a bare string referencing a
  key in `defs`, or a `{ dark, light }` pair for theme-mode-aware
  colors. Both `dark` and `light` are required when you use the variant
  form. Settings → General → Appearance → Mode (`themeMode` in
  `state.json`) picks which half is drawn: `dark`, `light`, or `auto` to
  follow the terminal's background.
- **`fontFamily`** (optional): a monospace font family name (for example
  `"Berkeley Mono"` or `"Fira Code"`). See [Font support by client](#font-support-by-client).
- **`$schema`** (optional): pointer back to Rove's JSON schema for
  editor autocomplete. The canonical URL is the one above.

You don't have to fill every slot; Rove has fallbacks (e.g.
missing `borderActive` falls through to `border`, missing `border`
falls through to `text`). The full slot list with fallbacks lives in
[`packages/rove/src/tui/context/theme-core.ts`](../packages/rove/src/tui/context/theme-core.ts).
The canonical example is
[`packages/rove-core/src/theme/claude.json`](../packages/rove-core/src/theme/claude.json).
Copy it as a starting point.

## Theme packages

A theme package is a directory instead of a file:

```text
~/.rove/themes/
├── darkside.json            a plain theme
└── ticket-cards/            a theme package
    ├── theme.json
    └── components/
        ├── TicketRow.tsx
        └── StatusStrip.tsx
```

The directory name is the theme's name, under the same rule as a file name
(letters, digits, `.`, `_`, `-`). If `ticket-cards.json` and `ticket-cards/`
both exist, the package is the one that loads.

`theme.json` is a theme JSON with a few more keys:

```json
{
  "$schema": "https://raw.githubusercontent.com/sma1lboy/rove/main/packages/rove/src/tui/context/theme/theme.schema.json",
  "description": "Floating card panes with engine-tinted session tickets.",
  "author": "you",
  "defs": { "ember": "#d97757", "ocean": "#5fa8ff" },
  "theme": {
    "background": { "dark": "#111110", "light": "#f7f5f0" },
    "backgroundPanel": { "dark": "#1b1a18", "light": "#ffffff" },
    "primary": "ember"
  },
  "engineColors": { "claude": "ember", "codex": "ocean", "default": "#7aa2f7" },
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

A package has one palette. Either it declares `defs` and `theme` like a plain
theme, or it sets `"extends": "<name>"` and uses the whole palette of a bundled
theme or a plain theme in `~/.rove/themes/`. Setting both is an error. A package
that only changes layout looks like this:

```json
{ "extends": "claude", "layout": { "frame": "cards", "radius": 12 } }
```

Unlike a plain theme, a package's `theme.json` is checked strictly: an unknown
key or a wrong type rejects the package and names the path, so a typo shows
instead of being ignored.

- **`description`** / **`author`** (optional): shown with the theme in the web picker.
- **`extends`** (optional): see above.
- **`engineColors`** (optional): a tint per engine id, plus an optional
  `"default"`. Values use the theme colour grammar and may name a `defs` key.
  Slot components get it as `data.engineColor` and the CSS variable `--tp-engine-color`.
- **`layout`** (optional):
  - `frame`: `"flush"` (edge-to-edge hairlines, the default) or `"cards"` (floating rounded panes).
  - `paneGap` / `shellPadding`: pixels, `0`–`32`.
  - `radius` (`0`–`24`), `radiusSm` (`0`–`20`), `radiusXs` (`0`–`16`).
  - `density`: `"compact"`, `"comfortable"` or `"spacious"`.
  - `railWidth`: default rail width in pixels, `180`–`420`.
  - `borderStyle`: `"hairline"`, `"solid"` or `"none"`.
  - `statusBar`: `"auto"` (only when the link is down), `"always"` or `"hidden"`.
- **`slots`** (optional): slot id → what to draw there.

### Slots

| Slot id | Surface | Declarative fields |
|---|---|---|
| `shell.frame` | Outer frame wrapping rail, workspace, side panel, and status bar | `taskCount`, `selectedTitle`, `panelOpen`, `railFolded` |
| `rail.frame` | Sidebar rail container | `unreadCount`, `taskCount`, `groupBy`, `sortBy` |
| `rail.groupHeader` | Project or state group header in the rail | `label`, `repo`, `count`, `collapsed`, `kind` |
| `rail.row` | Session row (including selection state and second line) | `title`, `branch`, `repo`, `engine`, `status`, `statusLabel`, `pr`, `todos`, `tokens`, `age`, `cloud`, `pinned`, `diffStats`, `cost` |
| `rail.footer` | Rail bottom strip (usage and Settings) | `usageSummary`, `settingsLabel`, `unreadCount` |
| `session.header` | Workspace session tab bar and panel launcher | `title`, `branch`, `repo`, `engine`, `status`, `tabCount`, `activeTab` |
| `panel.tabs` | Right side-panel header / tab strip | `kind`, `title`, `hint`, `tabCount`, `expanded` |
| `panel.section` | Right side-panel view / inspector body | `kind`, `title`, `branch`, `repo`, `engine`, `status`, `diffStats`, `todos`, `pr`, `cost` |
| `status.bar` | Footer bar below the terminal | `connection`, `taskTitle`, `branch`, `engine`, `status`, `diffStats`, `usageSummary` |

Each entry under `slots.<id>` takes one of:

- **A field layout**: `fields`, `secondaryFields`, `surface` (`"paper"`,
  `"sidebar"`, `"surface"`, `"inset"`, `"accentSoft"`, `"engineTint"`) and
  `variant` (`"default"`, `"card"`, `"compact"`, `"pill"`, `"minimal"`).
- **An element tree**: `tree`, in the [Mods](./PLUGIN-AUTHORING.md) element
  vocabulary (`box`, `text`, `button`, `input`) with `{{field}}` filled in as plain text.
- **A component**: `component` (a path under `components/`, `.tsx`, `.ts`,
  `.jsx` or `.js`) and optional `export` (default `"default"`). Not together with `tree`.
- **Nothing**: `hidden: true`.

### Components

The web bridge bundles a package's components when the page asks for them and
serves them from its own origin (`/themes/<name>/bundle.js`). `react` imports
resolve to the page's own React, so hooks work. Host controls and the live CSS
tokens come from `@rove/theme`:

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

A component receives `{ slot, data, defaultNode, children, spec, tokens, mode }`.
Returning `defaultNode` inside a wrapper adds to a slot without rebuilding it.
Edits to `theme.json` or `components/` show after a hard refresh of the page;
nothing is rebuilt and the bridge keeps running.

`data` holds the slot's fields from the table above, with the actions that go
with them (`onSelect`, `onToggle`, `onClose` and so on). Two slots carry more
than their own row:

- **`rail.row`**: `onMenu` opens the row's menu. Pass it the `contextmenu`
  event (`onContextMenu={data.onMenu}`), or a custom row has no way to rename,
  archive or delete its session.
- **`panel.section`**, for a component only:
  - `commits`: the branch's commits ahead of its base, newest first, each `{ sha, subject }`.
  - `sessions`: every session in the list, each `{ id, title, repo, branch,
    engineName, engineColor, statusKind, since, ahead, pr, selected, onSelect }`.
    `since` is when the session entered `statusKind`, in epoch milliseconds
    (`0` when unknown). Rove reports a session's state and when it began, not
    its history.
  - `index`: the column's place in the panel. The panel can show several
    columns side by side and calls the component once for each, so one that
    adds a header usually draws it only at `index === 0`.

A component file may import other files in the package (`./shared.tsx`).

On a phone the session list keeps Rove's own rows, which carry the swipe
actions, and a panel has no header of its own. A package's colours and its
`panel.section` still apply there.

### When a package is broken

- **`theme.json` does not load** (bad JSON, a bad colour, an unknown key, a
  missing component file): no client applies the package. The TUI and the web
  draw the default theme. The web shows a banner with the path and the reason,
  Settings → Appearance → Theme lists every theme that did not load, and
  `rove theme list` prints the same reason.
- **A component does not compile**: the web keeps the package's colours, draws
  the built-in layout, and shows the file, line and message.
- **A component throws while drawing**: only that slot goes back to the
  built-in one. If the whole page fails to draw, the package's layout and
  components are turned off until the next reload.

The banner and the Settings page both have **Switch to the default theme**.

### Examples

Six packages to copy are in the repository. Each has a light and a dark palette.

| Package | What it draws |
|---|---|
| [`zen`](./examples/themes/zen/) | The plainest one, meant as a base to start from. No cards or fills: a session is one line of type, its dot breathes while it runs, and the title gets heavier the more it needs you. |
| [`receipt`](./examples/themes/receipt/) | Sessions as receipt line items, status where the price would be. The right panel prints the selected session as a receipt: one line per commit, a stamp for its status. |
| [`subway`](./examples/themes/subway/) | The right panel draws the branch as a subway line: a station per commit, a dashed stretch for uncommitted work, the pull request as the interchange back to the base. The repo's other sessions run under it. |
| [`swimlane`](./examples/themes/swimlane/) | The right panel draws one time lane per session, a bar for each stretch it ran, waited for you, finished or stopped, starting from the state it was in when the page opened. |
| [`ticket-cards`](./examples/themes/ticket-cards/) | Floating card panes, an engine-tinted session row and a status strip. |
| [`status-inspector`](./examples/themes/status-inspector/) | Extends `claude`, lays out two-line rail rows from fields alone, and adds a status header above the right panel. |

![zen: sessions as single lines of type separated by hairlines](assets/themes/zen.png)

![receipt: sessions as receipt line items and the selected session printed as a receipt](assets/themes/receipt.png)

![subway: the selected branch drawn as a subway line with a station per commit](assets/themes/subway.png)

![swimlane: one time lane per session](assets/themes/swimlane.png)

![ticket-cards: floating card panes with engine-tinted session rows](assets/themes/ticket-cards.png)

![status-inspector: two-line rail rows and a status header above the right panel](assets/themes/status-inspector.png)

All six are also hosted on rove.run, so they install without a checkout:

```sh
rove theme add https://rove.run/themes/zen.package.json --use
```

See [Hosted themes](#hosted-themes) for the one-click install in the web client
and for what that file is.

## CLI

```sh
# List bundled + user-installed themes
rove theme list

# Install from a URL or local path. Default name is the basename.
rove theme add https://raw.githubusercontent.com/<you>/<repo>/main/<theme>.json
rove theme add ./my-theme.json --name darkside --use

# Auto-detect and import from a local terminal emulator (and switch to it)
rove theme import --list
rove theme import ghostty
rove theme import alacritty --name work-term --no-use

# Install a theme package from a local directory (theme.json + components/)
rove theme add ./ticket-cards --use

# Overwrite an existing user theme
rove theme add ./darkside.json --force
rove theme import ghostty --force

# Remove a user-installed theme or package (built-ins can't be removed)
rove theme remove darkside
```

`rove theme add` validates the JSON before writing and refuses to
overwrite without `--force`. Invalid themes are rejected with a
one-line reason; the schema rules are the same ones the boot-time
loader applies. A package is added from a local directory, or from a URL
or file that holds a [package bundle](#package-bundles).

## From your local terminal

Rove can auto-detect and import colors (background, foreground, cursor, ANSI
0–15 palette) and optional font family directly from your terminal emulator's
config files, with zero external dependencies and without executing Lua or
launching the terminal:

| Terminal | Paths probed | Formats supported |
| --- | --- | --- |
| **Ghostty** | `~/.config/ghostty/config`, `config.ghostty`, and on macOS `~/Library/Application Support/com.mitchellh.ghostty/config` (`config.ghostty`) | `background`, `foreground`, `cursor-color`, `palette = N=#hex`, `font-family`, `config-file` includes, and `theme = <name>` (`dark:…,light:…`) |
| **Kitty** | `~/.config/kitty/kitty.conf`, `~/.config/kitty/current-theme.conf` | `background`, `foreground`, `cursor`, `color0`–`color15`, `font_family`, and `include` directives |
| **Alacritty** | `~/.config/alacritty/alacritty.toml` (and `~/.alacritty.toml`, `%APPDATA%\alacritty\alacritty.toml` on Windows) | `[colors.primary]`, `[colors.cursor]`, `[colors.normal]`, `[colors.bright]`, `[[colors.indexed_colors]]`, `[font.normal]`, `[general] import = [...]` |
| **WezTerm** | `~/.wezterm.lua`, `~/.config/wezterm/wezterm.lua` | Static extraction of `colors = { background, foreground, cursor_bg, ansi, brights }`, `color_scheme` (`colors/<name>.toml`), `wezterm.font(...)`, and `wezterm.font_with_fallback(...)` |

Four ways to import and switch in one step:

- **CLI**: `rove theme import [ghostty|kitty|alacritty|wezterm]` (pass `--list`
  to inspect detected configs, `--no-use` to install without switching).
- **Agent / script API**: `rove api theme-import --list` or
  `rove api theme-import --terminal ghostty [--name <name>] [--force] [--no-switch]`.
- **TUI**: open **Settings → General → Appearance → Theme**; detected local
  terminals appear at the bottom of the picker (`↓ Import from <Terminal>`) with
  a live workspace preview before you press Enter.
- **Web**: open **Settings → Appearance → Theme**; detected local terminals
  appear under **From your terminals** — hover to preview colors and font, click
  to import (or sync) and switch immediately.

`rove theme add <path>` also accepts any standalone Ghostty, Kitty, Alacritty
TOML, WezTerm Lua/TOML, or Xresources (`*.background: #011627`) scheme file:

```sh
rove theme add ~/.config/alacritty/alacritty.toml --use
```

The file must set `background` and `foreground`; the 16 ANSI colors fill both
semantic UI roles (blue for the primary accent, red for errors, green and red
for diff lines) and explicit `terminalBlack`–`terminalBrightWhite` slots (plus
`cursor` when defined), while panels and borders are stepped from the
background toward the foreground. A hue the file leaves out falls back to the
text color. The imported theme is written as ordinary theme JSON under
`~/.rove/themes/` that you can edit by hand.

### Font support by client

When a terminal config specifies a monospace font family, Rove saves it as the
optional top-level `fontFamily` field in the imported theme JSON. Each client
applies it only where it actually controls font rendering:

- **Web (`rove-web`)**: applies `fontFamily` to `--mono` (UI monospace chrome)
  and embedded xterm.js terminals, keeping Rove's bundled Nerd Font symbols in
  the fallback stack so status-line icons still render. The font must be
  installed on the browser's device; otherwise the browser falls back to
  JetBrains Mono.
- **TUI (`rove`)**: **does not change fonts**. A TUI runs inside your host
  terminal emulator, which owns font selection and rendering; `fontFamily` is
  preserved in the JSON and ignored at draw time.
- **iOS / Android**: mobile clients do not load desktop fonts and ignore
  `fontFamily`.

## Publishing on GitHub

1. Commit your theme JSON to a public repo (or gist).
2. Click "Raw" on GitHub and copy the URL. It should look like
   `https://raw.githubusercontent.com/<you>/<repo>/main/<theme>.json`.
3. Share `rove theme add <raw-url>` with anyone who wants to install it.

That's the entire distribution mechanism: no plugin manifest, no
registry. The same shape is what Rove ships internally; your theme
doesn't have to know it's a "user" theme.

## Hosted themes

Ten more themes are hosted rather than bundled: `catppuccin`, `dracula`,
`everforest`, `gruvbox`, `kanagawa`, `nord`, `opencode`, `osaka-jade`,
`rose-pine`, `solarized`. Install any of them with one command:

```sh
rove theme add https://rove.run/themes/gruvbox.json
```

The six [example packages](#examples) are hosted too, each as one file:

```sh
rove theme add https://rove.run/themes/receipt.package.json
```

Preview them all at <https://rove.run/themes>. In the web client,
Settings → Appearance → Theme lists the hosted themes and packages you have not
installed under the installed ones, a package tagged `pkg`: point at one to
preview the page in its colours, click to install it and switch to it. The TUI
has no list of hosted themes; install one with the command, and it shows in the
TUI's theme picker.

### Package bundles

A package bundle is a theme package as one JSON file, so it can be served from
any static host and installed without unpacking an archive:

```json
{
  "rovePackage": 1,
  "name": "receipt",
  "theme": { "description": "…", "defs": {}, "theme": {}, "slots": {} },
  "files": { "components/LineItem.tsx": "import React from \"react\"\n…" }
}
```

`theme` is the package's `theme.json`, and `files` maps each file under
`components/` to its text. `rove theme add` installs a bundle from a URL or a
local file into `~/.rove/themes/<name>/` (`--name` overrides the bundle's own
name). Before anything is written it checks that every file is under
`components/`, ends in `.tsx`, `.ts`, `.jsx` or `.js` and has no `..`, and that
the package passes the same validation as one added from a directory. A bundle
of more than 64 files or 1 MB of text is refused. An installed package or plain
theme of the same name is left alone unless you pass `--force`.

rove.run's bundles are built from `docs/examples/themes/` when the site deploys
(`packages/rove-landing/scripts/build-theme-packages.mjs`). To host your own,
write the same JSON for your package and share its URL.

## Troubleshooting

- **Theme doesn't show up**: check `rove theme list` to confirm the
  file is being read. If it's missing, re-check the file extension
  (`.json`) and the directory path printed by `rove theme list`.
- **Terminal config not detected**: run `rove theme import --list` (or
  `rove api theme-import --list`). A config must declare at least
  `background` and `foreground` (either inline or in a referenced theme/include
  file on disk).
- **Theme rejected at boot**: `rove theme list` marks it `[broken]` with the
  reason, and Rove writes a `console.warn` line to
  stderr with the file path and the rejection reason. Run
  `rove doctor` for a full environment report and check the recent
  output above where you ran `rove`.
- **Want to override a built-in?** Drop a file with the same name
  (e.g. `~/.rove/themes/claude.json`). User files load after bundled
  ones and win on collisions.
