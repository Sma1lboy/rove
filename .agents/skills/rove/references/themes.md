# Changing how Rove looks

A look is a theme: a directory with a `theme.json`, and `components/` when a part of the
page is drawn differently. The working order is in the skill's "Asked for a new look?"
section; this page is the file to start from and the keys it takes.

## Start from this

Colours only: keep `defs` and `theme`, drop `layout` and `slots`. A `defs` name is yours
to choose; a `theme` key is one of Rove's colour slots, and one you leave out falls back
to a neighbour.

```json
{
  "description": "Neon magenta and cyan on near-black, sharp corners.",
  "defs": {
    "dBg": "#0a0612", "dPanel": "#120a20", "dInset": "#1c1130", "dMenu": "#24163d", "dLine": "#3a2466",
    "dText": "#e9e6ff", "dMuted": "#9a8fc4", "dMain": "#ff2a8a", "dSecond": "#00e5ff",
    "dRed": "#ff4b5c", "dYellow": "#fcee0a", "dGreen": "#39ff88",
    "lBg": "#f6f2ff", "lPanel": "#ebe4fb", "lInset": "#ddd2f5", "lMenu": "#d1c3f0", "lLine": "#b9a6e6",
    "lText": "#170b2e", "lMuted": "#5b4a85", "lMain": "#c4005e", "lSecond": "#00708a",
    "lRed": "#b3152a", "lYellow": "#7a6400", "lGreen": "#0b7a3d"
  },
  "theme": {
    "primary": { "dark": "dMain", "light": "lMain" },
    "secondary": { "dark": "dSecond", "light": "lSecond" },
    "accent": { "dark": "dSecond", "light": "lSecond" },
    "error": { "dark": "dRed", "light": "lRed" },
    "warning": { "dark": "dYellow", "light": "lYellow" },
    "success": { "dark": "dGreen", "light": "lGreen" },
    "info": { "dark": "dSecond", "light": "lSecond" },
    "text": { "dark": "dText", "light": "lText" },
    "textMuted": { "dark": "dMuted", "light": "lMuted" },
    "background": { "dark": "dBg", "light": "lBg" },
    "backgroundPanel": { "dark": "dPanel", "light": "lPanel" },
    "backgroundElement": { "dark": "dInset", "light": "lInset" },
    "backgroundMenu": { "dark": "dMenu", "light": "lMenu" },
    "backgroundDialog": { "dark": "dPanel", "light": "lPanel" },
    "border": { "dark": "dLine", "light": "lLine" },
    "borderActive": { "dark": "dMain", "light": "lMain" },
    "borderSubtle": { "dark": "dInset", "light": "lInset" },
    "selectedListItemText": { "dark": "dBg", "light": "lBg" }
  },
  "layout": { "frame": "cards", "paneGap": 8, "shellPadding": 8, "radius": 2, "density": "compact", "statusBar": "always" },
  "slots": {
    "rail.row": { "fields": ["title", "statusLabel"], "secondaryFields": ["branch", "engine"], "surface": "inset", "variant": "card" }
  }
}
```

## A whole package to start from

For a look, start from `zen`, the plainest package that redraws every part, and
reshape it. It is one command away, and installing it does not switch to it:

```bash
rove theme add https://rove.run/themes/zen.package.json      # lands in ~/.rove/themes/zen/
cp -R ~/.rove/themes/zen ~/.config/rove/looks/<name>         # your copy; edit this one
```

Its `theme.json` names a component for each slot; its `components/` has the top bar,
row, session header, session body and right panel, and `shared.tsx` shows how a
package ships CSS: a `<style href="rove-theme-<name>" precedence="default">` element
with rules under `[data-tp-pack="<name>"]`, the attribute on the page while your
package is in use. Rename every `zen` in those selectors to your name. Reshape that copy, or
read it and write a smaller package of your own: four or five components are enough
for a look. Delete the slots you leave to Rove. `phone.*` slots are
not drawn; drop them.

Six more to read for ideas (`receipt`, `subway`, `swimlane`, `mahjong`,
`ticket-cards`, `status-inspector`) install the same way from
`https://rove.run/themes/<name>.package.json`.

## What each part takes

- `fontFamily` in `theme.json` is the terminal's font: a monospace family or nothing.
  A serif or display face there breaks the terminal's text. Set the look's own type in
  your CSS (`[data-tp-pack="<name>"] { font-family: … }` on the parts you draw).
- `layout`: `frame` `flush`|`cards`; `paneGap`, `shellPadding` 0-32; `radius` 0-24,
  `radiusSm` 0-20, `radiusXs` 0-16; `density` `compact`|`comfortable`|`spacious`;
  `railWidth` 180-420; `panelWidth` 280-900; `borderStyle` `hairline`|`solid`|`none`;
  `statusBar` `auto`|`always`|`hidden`. No other keys.
- A field slot takes `fields`, `secondaryFields`, `surface` (`paper`, `sidebar`,
  `surface`, `inset`, `accentSoft`, `engineTint`) and `variant` (`default`, `card`,
  `compact`, `pill`, `minimal`). `rail.row` fields: `title`, `branch`, `repo`, `engine`,
  `status`, `statusLabel`, `pr`, `todos`, `tokens`, `age`, `pinned`, `diffStats`.
- A component is `export default function X({ data, defaultNode })` in
  `components/X.tsx`, named as `"shell.topBar": { "component": "components/X.tsx" }`.
  Colour it with the page's variables so it follows the palette: `var(--paper)`,
  `--surface`, `--inset`, `--line`, `--ink`, `--muted`, `--accent`, `--info`,
  `--success`, `--warning`, `--error`, `--mono`. Return `defaultNode` inside your
  wrapper to add to a slot instead of rebuilding it.
- No `<input>`, `<textarea>` or `contenteditable` in a component: the package is
  refused. Take `ui.Composer` and `ui.SearchField` from `@rove/theme`.
- A component in `rail.row` needs `onContextMenu={data.onMenu}`, or the row loses its
  menu. One in `rail.header` replaces Rove's page links: draw `data.pages`. With a
  `shell.topBar` Rove draws no rail fold button: call `data.onToggleRail`.
- Every slot, each slot's `data`, and seven packages to copy:
  `https://raw.githubusercontent.com/sma1lboy/rove/main/docs/themes.md` and
  `docs/examples/themes/` in the same repo. Read it before writing a component.

## What a component's `data` holds

Use these names. A name that is not here is `undefined`, and nothing warns you: a
count read from a field that does not exist draws as 0.

| Slot | Where it is | `data` | `defaultNode` |
|---|---|---|---|
| `shell.topBar` | a bar across the top of the whole page | `taskCount` (sessions in all), `counts` (`counts.needs`, `counts.working`, `counts.ready`, `counts.idle` add up to it), `filter`, `onFilter(state \| null)`, `selectedTitle`, `unreadCount`, `pages`, `mode`, `onSetMode("dark" \| "light")`, `onNewSession`, `onOpenSettings`, `onOpenInbox`, `railFolded`, `onToggleRail` | none: Rove draws no top bar |
| `rail.header` | top of the session list | `taskCount`, `counts`, `filter`, `onFilter`, `unreadCount`, `query`, `onSearch(text)`, `onNewSession`, `onOpenInbox`, `pages` | the wordmark and page links |
| `rail.groupHeader` | a project's heading in the list | `label`, `repo`, `count`, `collapsed`, `onToggle` | the heading |
| `rail.row` | one session in the list | `title`, `branch`, `repo`, `engineName`, `engineColor`, `model`, `statusKind`, `statusLabel`, `state` (`needs`, `working`, `ready`, `idle`), `selected`, `pinned`, `age`, `pr`, `todos` (`done`, `total`), `diffStats`, `onSelect`, `onMenu` | the row |
| `rail.footer` | bottom of the list | `usageSummary`, `settingsLabel`, `unreadCount`, `onOpenSettings`, `onOpenInbox` | usage and Settings |
| `session.header` | the bar over the open session | `title`, `branch`, `repo`, `engineName`, `engineColor`, `model`, `statusKind`, `state`, `tabs` (`id`, `label`, `active`), `onSelectTab(id)`, `views`, `onShowView(kind)` | the tab bar |
| `session.body` | the centre, under the header | the same, plus `taskId` and `onSend(text)` | the terminal |
| `panel.frame` | the whole right column | `title`, `branch`, `repo`, `engineName`, `statusKind`, `state`, `views` (`kind`, `title`, `open`), `onShowView(kind)` | whichever of Rove's views is shown |
| `status.bar` | the strip under everything | `connection`, `taskTitle`, `branch`, `engineName`, `statusKind`, `usageSummary` | the strip |

A page link in `pages` is `{ id, label, active, onOpen }`. For more than this (every
session, the conversation, commits, checks) a slot lists kinds in `"data"`; see the
"More data" part of the page linked above.

## Check it

`rove theme add <dir> --use` prints `installed theme package "<name>" (active)`. Then
`rove theme list` ends with `in use: light <name>, dark <name>`. A refusal prints the
key or the file and line instead, and the theme in use is unchanged.

That checks the files, not the picture. Tell the user which look you took and what
should now be on screen, and say plainly that you have not seen it. If you can open
the page (a browser tool, `rove api web snap` in Rove Desktop), look before you report.
