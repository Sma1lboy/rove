# Rove UI

Your first ADE UI components. The component source Rove's web client uses, kept in a form other projects can install with the shadcn CLI:

```bash
npx shadcn@latest add @rove/button
```

The registry and the docs are at https://ui.rove.run ; a project adds `"@rove": "https://ui.rove.run/r/{name}.json"` to `registries` in its `components.json`. Releases are named by month (`2026.12`) and cut with one button, see `docs/RELEASING.md`.

Rove imports these files directly (`@sma1lboy/rove-ui/button.tsx`), so there is one copy. `registry.json` lists what gets published; `bun run registry` turns it into the JSON files a registry serves.

Today `Button`, `AgentStatus`, `Menu`, `MenuSheet`, `Segmented`, `Tabs`, `Switch`, `Keycap`, `Dots`, `ErrorLine`, `Fold`, `Swap`, `Arrive`, `ConfirmInline`, `TextField`, `NumberField`, `ToolbarSearch`, `Pending`, `Stale`, `Popover`, `OptionList`, `SearchList`, `Chip`, `Toaster`, the tooltip (`installTooltips`), `DialogShell`, `TextDialog`, `ConfirmDialog`, `ChoiceDialog`, `Sheet`, `PickSheet`, `SwipeRow`, `followVisualViewport`, `usePullDown`, `Select`, the settings rows (`Group`, `Row`, `Toggle`, `Choice`, `TextRow`, `IntRow`, `ReadOnlyRow`), `Chevron`, `Mark`, the transcript rows (`ChatRow`, `ChatFoldRow`) and the chat composer pieces (`ChatBar`, `ChatChip`, `SendOrStop`, `ContextRing`, `PickerMenu`, `QueueRows`, `JumpToLatest`), `CheckRow`, `NavRow`, `ResizeGrip`, `TaskBox`, `PairDigits`, `CountBadge`, `Legend`, `Facts`, `CardHead` and `Section` live here. The rest of `packages/rove-web/src/ui` moves over in later steps.

## Behaviour from UI SDK

`Tabs`, `OptionList`, `SearchList`, `Segmented`, `NumberField` and `ToolbarSearch` take their keyboard, focus and ARIA from [UI SDK](https://ui-sdk.dev) (`@ui-sdk/react` and `@ui-sdk/core`, pinned to `0.1.0-beta.25`, imported by subpath such as `@ui-sdk/react/listbox`). Rove's classes still draw every part, and the props are the ones these components always had. An item built on it lists both packages under `dependencies` in `registry.json`, so the shadcn CLI installs them with it.

## Rules for a file in `src/`

- Import a sibling as `./name`, with no `.ts` suffix. The shadcn CLI copies relative imports as they are, and not every project allows the suffix.
- Every file of an item is `registry:ui` with `target: "@ui/rove/<file>"`, so the files land in one folder and the relative imports still resolve. The `rove/` folder keeps them apart from a project's own `button.tsx`.
- Import nothing from `packages/rove-web`.
- No `t()` and no store. Copy a component shows by itself is an English default that a prop overrides (`cancelLabel`); Rove passes its translation from a wrapper in `packages/rove-web/src/ui`. State comes in as props.
- Name colours the way shadcn does (`bg-background`, `text-foreground`, `border-border`, `bg-primary`…). To read a variable directly use those names too (`var(--foreground)`), never `var(--accent)` or `var(--muted)`: in Rove a theme sets those two with a different meaning.

## Shape and surface

One look for every piece. A component picks from these and adds no radius, fill or shadow of its own.

| What | Radius | Fill |
| --- | --- | --- |
| The page | none | `bg-canvas` |
| A card on the page | `rounded-panel` (20px) | `bg-panel`, no shadow, at most an edge in `outline-hairline outline-border/60` (it takes no width, so text in the card starts under the label above it) |
| A menu, popover, dialog or toast | `rounded-overlay` (16px), a one-line toast is a pill | `bg-popover`, `shadow-popover` or `shadow-dialog`, hairline in `border-border/60` |
| A row inside a list or a menu, a thumbnail | `rounded-item` (10px) | nothing at rest, `bg-accent` on hover, `bg-selected` when current |
| A button, field, select, chip, switch, segment | `rounded-control` (a pill) | `bg-control` with no border (`CONTROL_FILL`, `FIELD_EDGE` in `recipes.ts`); `bg-panel` when it sits straight on the canvas |
| A field with more than one line | `rounded-overlay` | same as a field |
| The picked one of a few | `rounded-control` | a `bg-raised shadow-knob` thumb that slides inside a `bg-control` track |

- Fill tells things apart, not lines. A line is for splitting rows in one surface, never for the edge of a control.
- One `primary` action per surface. `ink` is the current page in a navigation bar, or the main action where the brand colour already appears.
- A tint carries meaning: `bg-success/12 text-success`, `bg-destructive/10 text-destructive`. No colour for decoration.
- Focus is always visible: `outline-ring` on a button, a `border-ring` edge on a field.
- Radii nest: the inner one is the outer one minus the gap between them.
- Control heights stay 24, 28 and 32px (`sm`, `md`, `lg`), because Rove's toolbars line up on them. `xl` (40px) is for a page's main action.

## Checking an install

`bun run try-install` builds the registry, serves it on localhost, installs every item into a new Vite + React + Tailwind v4 project, then type-checks and builds that project. It needs the network and takes about a minute, so `pre-pr` does not run it.

## Colours and motion

Components read shadcn's colour names plus eleven of ours (`subtle-foreground`, `border-strong`, `primary-soft`, `selected`, `success`, `warning`, `info`, `canvas`, `panel`, `raised`, `control`). Two registry items cover them:

- `theme` is what every component depends on. It adds the eleven names with defaults worked out from the project's own shadcn colours, and never sets a name shadcn owns, so a project keeps the theme it has. It also carries the control, row, overlay and panel radii, the 12px and 13px text sizes, the hairline rule, the `touch`, `narrow`, `w-narrow`, `keyboard` and `short` variants, the 14px and 16px text sizes, the scrim colour behind a sheet (half-black unless the project sets `--scrim`) and the motion.
- `theme-rove` is Rove's own colours as a shadcn theme: light on `:root`, dark under `.dark`. A project without a shadcn theme installs it; a project with one can skip it. `packages/rove-web/test/rove-ui-theme.test.ts` fails when these values drift from Rove's bundled `claude` theme.

Rove's stylesheet does not take colours from here, a Rove theme sets them at run time. It does import `theme.css`, which `bun scripts/theme-css.ts` writes from the `theme` item: the motion, `border-hairline`, `outline-hairline`, `touch`, `w-narrow`, `keyboard` and `short`. Run the script after editing that item; the same test fails when the file is out of date. `narrow` is left out of `theme.css` because Rove's follows its own layout class, not the viewport.
