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
pickers (Settings → General → Appearance → Light theme / Dark theme in the TUI,
or Settings → Appearance → Theme in the web client, which shows the pick for the
mode on screen; in Auto a switch above it picks which of the two you are changing).

You pick one theme for light mode and one for dark mode; Mode (`themeMode`)
decides which of the two is on screen, and `auto` swaps them as the terminal
or browser changes. Both start as `claude`. The picks are `theme.light` and
`theme.dark` in `state.json`. A pick you have not made yet falls back to
`activeTheme`, the single theme older Rove versions saved, so an upgrade keeps
the theme you had in both modes. A user theme with the same name as a
bundled one wins. The web client rereads the directory each time Settings opens,
so a new or edited file shows there without a restart; its **Make one with an
agent** link opens a Scratch session whose agent is asked to write a theme and
switch Rove to it (see
[What an agent may edit](./CONFIGURATION.md#what-an-agent-may-edit)).

In any session you can also just ask: "make Rove look like a paper notebook".
An agent with the Rove skill writes the theme or package, installs it with
`rove theme add --use`, and the Rove you are looking at changes.

## JSON shape

A theme is a JSON object with `theme` (required) and optional `mode`, `defs`,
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
  form. The half drawn is the one for the mode the theme is picked for:
  the light theme draws its `light` halves, the dark theme its `dark` halves.
- **`mode`** (optional): `"dark"` or `"light"`, for a theme made for one
  mode only. Settings offers it only as that mode's theme, and
  `rove theme add --use` / `rove theme import` make it only that mode's pick.
  It needs nothing else: write plain colors instead of `{ dark, light }`
  pairs. Leave `mode` out and the theme is offered for both. A package takes
  `mode` in its `theme.json` the same way, also next to `extends`.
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
  `"default"`. An engine you added as a preset of a built-in one (a second
  Claude account, say) takes that built-in engine's tint unless its own id is
  listed. Values use the theme colour grammar and may name a `defs` key.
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
| `shell.topBar` | A bar across the top of the page, above all three columns. Rove draws none | `taskCount`, `selectedTitle`, `filter` |
| `rail.frame` | Sidebar rail container | `unreadCount`, `taskCount`, `groupBy`, `sortBy` |
| `rail.header` | Top of the rail: the wordmark line and the page links under it | `taskCount`, `unreadCount`, `query` |
| `rail.groupHeader` | Project or state group header in the rail | `label`, `repo`, `count`, `collapsed`, `kind` |
| `rail.row` | Session row (including selection state and second line) | `title`, `branch`, `repo`, `engine`, `status`, `statusLabel`, `pr`, `todos`, `tokens`, `age`, `cloud`, `pinned`, `diffStats`, `cost` |
| `rail.footer` | Rail bottom strip (usage and Settings) | `usageSummary`, `settingsLabel`, `unreadCount` |
| `session.header` | Workspace session tab bar and panel launcher | `title`, `branch`, `repo`, `engine`, `status`, `tabCount`, `activeTab` |
| `session.body` | The centre column under the header: the terminal | `title`, `branch`, `repo`, `engine`, `status`, `tabCount`, `activeTab` |
| `session.footer` | A strip under the terminal. Rove draws none | same as `session.body` |
| `panel.frame` | The whole right column: the package's own tabs and views | `title`, `branch`, `repo`, `engine`, `status`, `activeView` |
| `panel.tabs` | Right side-panel header / tab strip | `kind`, `title`, `hint`, `tabCount`, `expanded` |
| `panel.section` | Right side-panel view / inspector body | `kind`, `title`, `branch`, `repo`, `engine`, `status`, `diffStats`, `todos`, `pr`, `cost` |
| `package.view` | A view of the package's own that needs no session, in the centre column (on a phone, the pane) while `packageView` names one. Rove draws none | `taskCount`, `selectedTitle`, `filter`, `unreadCount` |
| `phone.*` | The phone layout's own six slots, see [On a phone](#on-a-phone) | |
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

`layout.railWidth` (180 to 420) and `layout.panelWidth` (280 to 900) set the
left and right column widths in pixels. A width the user dragged wins over both.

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

A component receives `{ slot, data, defaultNode, children, spec, tokens, mode, locale }`;
`locale` is `"en"` or `"zh"`, for the package's own words.
Returning `defaultNode` inside a wrapper adds to a slot without rebuilding it.
Edits to `theme.json` or `components/` show after a hard refresh of the page;
nothing is rebuilt and the bridge keeps running.

`data` holds the slot's fields from the table above, with the actions that go
with them (`onSelect`, `onToggle`, `onClose` and so on). The exact shape of
every slot's `data` is in
[`slots.ts`](../packages/rove-core/src/theme/package/slots.ts). What the slots
beyond a plain row carry:

- **`rail.row`**: `onMenu` opens the row's menu. Pass it the `contextmenu`
  event (`onContextMenu={data.onMenu}`), or a custom row has no way to rename,
  archive or delete its session. `model` is the model the session was started with.
- **`shell.topBar`** and **`shell.frame`** get the same data (`shell.frame`
  also has `panelOpen` and `narrow`): `counts`, `filter` and `onFilter(bucket | null)`, which
  narrows the session list to one bucket. Every session is in exactly one of
  four states: `needs` (a prompt, a failure, or a finished turn nobody opened),
  `working`, `ready` (handed back, or a pull request open) and `idle`. The four
  add up to the list, and a row's and a session's `state` names the one it is
  in, so a filter's count and the rows under it agree. `attention` (stopped on
  an error) and `merged` (its pull request is merged) count sessions across
  the states. `counts` also carries `waiting-on-you`, `ready-for-review`,
  `landing` and `unknown` for packages written before the states: those read a
  session another way and match no row;
  `mode` and `onSetMode("dark" | "light")`; `onNewSession`, `onOpenSettings`,
  `onOpenInbox`, `unreadCount`, and `pages` (the links Rove draws in the rail:
  Routines and so on, each `{ id, label, active, onOpen }`). A package with a
  top bar gets no fold button from Rove, so both also have `railFolded` and
  `onToggleRail`.
- **`rail.header`**: the same `counts`, `filter` and `onFilter`; `query` and
  `onSearch(text)` for the list's search; `onNewSession`, `onOpenInbox`,
  `unreadCount`; and `pages`, the links Rove draws there (Routines and so on),
  each `{ id, label, active, onOpen }`. A package that fills this slot replaces
  those links, so draw `pages` somewhere or they cannot be reached by mouse.
- **`session.header`, `session.body`, `session.footer`**: the open session
  (`title`, `branch`, `repo`, `worktree`, `engineName`, `engineFamily`,
  `engineColor`, `model`,
  `statusKind`, `state`), its tabs (`tabs`, `onSelectTab`) and Rove's own
  views of it (`views`: `{ kind, title }` for Files, Diff, Context and the
  rest, titled in the reader's language). `session.body` and
  `session.footer` also have `onSend(text)`, which types into the session's
  engine and submits. All three have `onShowView(kind)`, which shows one of
  Rove's own views of the session (`files`, `diff`, `chat`, ...): the side
  panel's column, or on a phone the pane; `view` is the one in the pane on a
  phone (`terminal`, `files`, ...). `session.body`'s `defaultNode` is the terminal: draw it
  to show the terminal, leave it out to show something else there, or switch
  between the two.
- **`panel.frame`**: the right column, which stays open for every session while
  a package fills this slot. `views` lists Rove's own views (Files, Diff,
  Browser, Context, Chat), each `{ kind, title, open }`; `onShowView(kind)`
  shows that one alone and `defaultNode` draws it. So a package draws a tab bar,
  its own view for its own tabs, and `defaultNode` for Rove's.
- **`panel.section`**: `index` is the column's place in the panel. The panel
  can show several columns side by side and calls the component once for each,
  so one that adds a header usually draws it only at `index === 0`. Its
  component gets `commits` and `sessions` (below) without asking.

#### More data

A slot with a component can ask for more by listing kinds in `data`:

```json
"panel.frame": { "component": "components/Panel.tsx", "data": ["sessions", "transcript", "checks"] }
```

Rove reads a kind only while the active package has a slot that lists it, and
reads it once however many slots list it. Each arrives as a field of the same
name on the component's `data`. `sessions`, `usage`, `activity` and `decisions`
cover every session; the rest describe the selected one.

| Kind | What the component gets |
|---|---|
| `sessions` | Every session: `{ id, title, repo, branch, worktree, engineId, engineName, engineFamily, engineColor, model, statusKind, state, since, ahead, diffStats, pr, baseRef, parentId, createdAt, selected, onSelect }`. `since` is when it entered `statusKind`, in epoch milliseconds (`0` when unknown). `diffStats` is its uncommitted work counted in files, never lines: `files` in all, `added` new or changed, `removed` deleted. `parentId` is the session it was started from. `worktree` is the last segment of the session's own directory, absent for one that runs in the repo's checkout. |
| `commits` | The branch's commits ahead of its base, newest first: `{ sha, subject, at }`. |
| `files` | Files changed against the base: `{ path, status, added, removed }`. |
| `transcript` | The conversation, oldest first, updated live: `{ index, role, at, text, thinking, tools }`; `thinking` is the engine's reasoning before that message, when it wrote any down. Each tool call is `{ id, name, summary, failed, input, output, endedAt }`: `summary` is its one telling argument (a command, a path), `input` is what the engine wrote, in that engine's own shape, `output` is what the call returned as text, cut at 4000 characters, and `endedAt` is when that result was written (the call began at its entry's `at`). Calls an engine made together get their results together, so a quick call made beside a slow one shows the slow one's time. |
| `usage` | One reading per engine and quota window: `{ label, engineId, engineColor, window, pct, tone, detail, resetsAt }`. |
| `context` | The context window: `{ percent, used, window }`, or `null` when the engine reports none. |
| `checks` | The pull request's checks: `{ name, state, durationMs, url }`, `state` one of `pass`, `fail`, `pending`, `skipped`. Empty without a pull request. |
| `activity` | What the 24 most recently active sessions did lately, oldest first: `{ sessionId, kind, at, detail, summary, endedAt }`. `kind` is `tool` or `tool-failed` for a tool call (`detail` is the tool's name), `thinking` for written reasoning (`summary` is how it starts), else an engine event such as `tool-pre`, `turn-complete`, `subagent-start`, `subagent-stop`. An engine event is in the list within a second of the engine reporting it, so a package can draw it as it happens; the tool call it belongs to follows, with its `summary`, once the session's conversation is read again. A tool call has `endedAt` once its result is in. It holds each session's last 150 messages, not its whole history. |
| `decisions` | Questions sessions are waiting on you for (a session asks one with `rove api gate-raise`): `{ id, sessionId, question, options, recommended, at, onAnswer }`. `options` are `{ key, label, detail }`; `onAnswer({ option: key })` or `onAnswer({ text })` answers it and Rove hands the answer to the session. An engine's own permission prompt is not one of these: it lives in the terminal. |

Times are epoch milliseconds. Rove does not record what a session cost or how
fast it produces tokens, so no kind carries those.

A package's stylesheet can reach the page through `[data-tp-pack="<name>"]` on
the root element, set while the package is active. The three columns carry
`data-tp-region="rail"`, `"workspace"` and `"panel"`, so a package can pad, tint
or dim one of them: `[data-tp-pack="zen"] [data-tp-region="rail"] { opacity: .3 }`.

`shell.frame` wraps all three columns: its `defaultNode` is the page. A
component there can put something beside the page (an icon strip, say, in a
flex row with `defaultNode` taking the rest: give the wrapper `display: flex;
flex: 1; min-height: 0`) or draw over it.

#### Rove's own controls

A package restyles and lays out. It does not rebuild what Rove's controls do.
Anything a person types into, and the views that read a session, come from
Rove through `ui` in `@rove/theme`:

| Control | What it is | Props |
|---|---|---|
| `ui.Composer` | The message box for a session: paste or drop a picture to attach it, dictation, a draft kept per tab, Enter that waits for an IME | `taskId`, `placeholder`, `sendLabel` (adds a Send button) |
| `ui.SearchField` | A one-line search field; Escape clears it | `value`, `onChange(text)`, `placeholder` |
| `ui.Terminal` | The session's terminal. Only inside a `session.body` component (it is that slot's `defaultNode`) | none |
| `ui.Transcript` | The conversation as the Chat tab draws it: messages, tool calls that open to their whole argument, harness notices as one line, older pages on scroll, live updates | `taskId`, `show` |
| `ui.Decision` | A decision's answers: a button per option, or a text field when it has none | `decision` (one of `data.decisions`), `sendLabel` |

`ui.Transcript`'s `show` adds to each entry: `thinking` (the engine's
reasoning), `output` (the last lines a call returned), `duration` (how long a
call ran), `edits` (the removed and added lines of an edit), and `open` (calls
with something under them start open).

The reason is behaviour. A message box a package builds itself cannot take a
pasted picture, attach a file, keep a draft or wait for an
IME, and a session row it builds cannot be swiped. So Rove refuses a package
whose component files contain an `<input>`, a `<textarea>` or a
`contenteditable` element: it does not load, every client falls back to the
default theme, and Settings names the file and line.

Every part of these controls carries a `data-tp-part` attribute, and that is
how a package restyles them from its stylesheet
(`[data-tp-pack="zen"] [data-tp-part="composer-row"] { … }`). A part a design
has no place for (the who and time line over each message, say) is hidden the
same way:

| Control | Parts |
|---|---|
| Composer | `composer`, `composer-row`, `composer-attachments` (empty until something is attached), `composer-attach`, `composer-field`, `composer-input`, `composer-send` |
| Search field | `search` |
| Transcript | `transcript` (with `data-live` while the session works), `transcript-thread`, `entry` (with `data-role`), `entry-head`, `entry-who`, `entry-time`, `entry-copy`, `entry-text`, `thinking`, `tools-fold`, `tools-summary`, `tool` (with `data-tool` and `data-failed`), `tool-line`, `tool-name`, `tool-arg`, `tool-time`, `tool-full`, `tool-output`, `tool-edit` (its lines have `data-line="add"` or `"del"`), `notice` (with `data-status`) |
| Decision | `decision` (with `data-answered`), `decision-option` (with `data-recommended`), `decision-input` |

A component file may import other files in the package (`./shared.tsx`).

#### On a phone

> **Not drawn for now.** Theme packages are desktop only: on a phone (a page under 560px wide) Rove draws its
> own phone UI in the package's colours, and no slot of the package is mounted, `phone.*` included. What follows
> describes the slots as a manifest may still declare them; they validate and are ignored.

A phone shows one pane at a time: the session list, or the open session (or
one of Rove's pages). `shell.topBar`, `rail.header`, `rail.row`,
`rail.groupHeader`, `rail.footer` and `panel.frame` are not drawn there. A
package draws the phone with these instead, and a slot it leaves out keeps
Rove's own phone UI:

| Slot id | Replaces | Data |
|---|---|---|
| `phone.topBar` | Nothing: a bar above both panes. Rove draws none | the bar data below |
| `phone.listHeader` | The line above the list (wordmark, Routines, Extensions) | the bar data, plus `query` and `onSearch(text)` |
| `phone.groupHeader` | A group header in the list | as `rail.groupHeader` |
| `phone.row` | A session row in the list | as `rail.row` |
| `phone.sessionHeader` | The bar over an open session or page (back, title, the view picker) | the bar data |
| `phone.tabs` | The bar at the bottom (Settings, Inbox, New session). The package's sits under the page; Rove's floats over it | the bar data |

The bar data is everything `shell.topBar` gets (`counts`, `onFilter`, `pages`,
`unreadCount`, `mode`, `onSetMode`, `onNewSession`, `onOpenSettings`,
`onOpenInbox`), plus what moves between the panes:

- `pane`: `"list"`, `"session"`, `"page"` (one of Rove's pages) or `"view"`
  (the package's own `package.view`). `onShowList()` and
  `onShowSession()` switch (the session is the selected one). `title` is the
  session's title or the page's name.
- `views`, `view`, `onShowView(kind)`: what the open session can show
  (`terminal`, then Rove's own views such as `chat`, `files`, `diff`), the one
  on screen, and the way to show another.
- `packageView` and `onPackageView(name | null)`: a tab of the package's own.
  Rove keeps the name the package gives and hands it to every page-level and
  session slot (`session.body` has it too); the package decides what to draw
  for it. So a tab bar with "list / terminal / feed" calls `onShowList()`,
  `onShowView("terminal")` and `onPackageView("feed")`, and `session.body`
  draws the feed when `data.packageView === "feed"` and `defaultNode`
  otherwise. Naming a view brings the session pane up; `onShowView` clears it.
  A view that needs no session (every session on one timeline, say) goes in
  the `package.view` slot instead: while `packageView` is set and the package
  fills that slot, it takes the whole pane (on a desktop, the centre column),
  with no session selected too. Picking a session, or `onPackageView(null)`,
  leaves it. Its data is what `shell.topBar` gets, plus `narrow` and
  `onShowView(kind)`, which leaves it for one of Rove's views of the selected
  session.

A package's `phone.row` keeps Rove's swipe actions, which wrap whatever it
draws; give it `onContextMenu={data.onMenu}` for the long-press menu. A
package that fills `phone.listHeader`, `phone.sessionHeader` or `phone.tabs`
replaces the buttons Rove had there, so draw `pages`, `onOpenSettings`,
`onOpenInbox` and `onNewSession` somewhere, and a way back to the list.

`session.header`, `session.body`, `session.footer`, `panel.section` and
`shell.frame` are drawn on a phone as on a desktop, with `data.narrow` true. While the
phone shows one of Rove's own views in the pane (Files, Diff, Chat, ...),
`session.body` steps aside for it. The list and the session pane carry
`data-tp-region="rail"` and `"workspace"` on a phone too, for a package that
frames them (margins, a card edge) from its stylesheet.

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

Seven packages to copy are in the repository. Each has a light and a dark palette,
so each is offered as both the light and the dark theme. The web client draws
a package's layout and components while that package is the pick for the mode
on screen; switching mode swaps to the other pick's package (or to none) at
once.

| Package | What it draws |
|---|---|
| [`zen`](./examples/themes/zen/) | The plainest one, meant as a base to start from. A hairline top bar with the four session states as filters; sessions as single lines of type, each tagged with the state it counts in, in that state's colour; the conversation as plain type with the terminal one switch away. The right panel is a dry garden: a stone per session in its state's colour, nearer its repo's centre the more recently it did anything, with a ripple for each engine event as it happens and a pebble for each subagent still out. |
| [`receipt`](./examples/themes/receipt/) | A paper desk with three card columns. Sessions are tickets with a status stamp, the conversation is a structured log with tool output boxes, and the right panel prints the selected session as a receipt: one line per tool call with its time and duration, totals, a stamp, a barcode from the session id and a tear-off stub. |
| [`subway`](./examples/themes/subway/) | A transit control room. Sessions are line tickets with a station dot per commit, and the right panel draws the selected branch as a subway line: a station per commit, a dashed stretch for uncommitted work, the pull request as the interchange back to the base, with the repo's other sessions as sibling lines, the changed files and the pull request's checks under the map. |
| [`swimlane`](./examples/themes/swimlane/) | The right panel is a wide timeline with one lane per session and a block for each tool call, placed by its start and end and coloured by kind, with arcs from a session to the ones it started, a concurrency wave and the newest event under the lanes. Sessions are cards showing their latest tool call. |
| [`mahjong`](./examples/themes/mahjong/) | Jade felt and carved ivory. Keeps Rove's rail and workspace as they are and turns the right panel into a playable four-player mahjong table (136 tiles, chow, pong, and four-sets-plus-pair wins) with your local engines seated around the table as bots, while keeping Rove's own panel views reachable from the tab bar. |
| [`ticket-cards`](./examples/themes/ticket-cards/) | Floating card panes, an engine-tinted session row and a status strip. |
| [`status-inspector`](./examples/themes/status-inspector/) | Extends `claude`, lays out two-line rail rows from fields alone, and adds a status header above the right panel. |

![zen: a hairline top bar with four state filters, sessions as single lines of type, the conversation as plain type and a dry garden of sessions on the right](assets/themes/zen.png)

![receipt: sessions as tickets, a structured log in the centre and the selected session printed as a receipt](assets/themes/receipt.png)

![subway: line tickets on the left and the selected branch drawn as a subway line with a station per commit](assets/themes/subway.png)

![swimlane: session cards on the left and one time lane per session with a block per tool call](assets/themes/swimlane.png)

![mahjong: jade felt and carved ivory mahjong table in the right panel with local engines seated around the table](assets/themes/mahjong.png)

![ticket-cards: floating card panes with engine-tinted session rows](assets/themes/ticket-cards.png)

![status-inspector: two-line rail rows and a status header above the right panel](assets/themes/status-inspector.png)

All seven are also hosted on rove.run, so they install without a checkout:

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

# Switch to a bundled or installed theme
rove theme use claude

# Remove a user-installed theme or package (built-ins can't be removed)
rove theme remove darkside
```

`add --use`, `import` and `use` change the theme in every Rove that is running:
the TUI and an open web page redraw within a second, with no restart or reload.
Running `add --force --use` again after editing a theme redraws the web page with
the edit. `rove theme list` ends with the light and dark picks in use.

Adding a package from a directory compiles its components first. One that does not
compile is refused with its file and line, and the installed theme is left as it was.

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

The seven [example packages](#examples) are hosted too, each as one file:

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
