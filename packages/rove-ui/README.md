# Rove UI

Your first ADE UI components. The component source Rove's web client uses, kept in a form other projects can install with the shadcn CLI:

```bash
npx shadcn@latest add @rove/button
```

The registry and the docs are at https://ui.rove.run ; a project adds `"@rove": "https://ui.rove.run/r/{name}.json"` to `registries` in its `components.json`. Releases are named by month (`2026.12`) and cut with one button, see `docs/RELEASING.md`.

Rove imports these files directly (`@sma1lboy/rove-ui/button.tsx`), so there is one copy. `registry.json` lists what gets published; `bun run registry` turns it into the JSON files a registry serves.

Today `Button`, `AgentStatus`, `Menu`, `MenuSheet`, `Segmented`, `Tabs`, `Switch`, `Keycap`, `Dots`, `ErrorLine`, `Fold`, `Swap`, `Arrive`, `ConfirmInline`, `TextField`, `NumberField`, `ToolbarSearch`, `Pending`, `Stale`, `Popover`, `OptionList`, `SearchList`, `Chip`, `Toaster`, the tooltip (`installTooltips`), `DialogShell`, `TextDialog`, `ConfirmDialog`, `ChoiceDialog`, `Sheet`, `PickSheet`, `SwipeRow`, `followVisualViewport`, `usePullDown`, `Select`, the settings rows (`Group`, `Row`, `Toggle`, `Choice`, `TextRow`, `IntRow`, `ReadOnlyRow`), `Chevron`, `Mark`, the transcript rows (`ChatRow`, `ChatFoldRow`) and the chat composer pieces (`ChatBar`, `ChatChip`, `SendOrStop`, `ContextRing`, `PickerMenu`, `QueueRows`, `JumpToLatest`), `CheckRow`, `NavRow`, `ResizeGrip`, `TaskBox`, `PairDigits`, `CountBadge`, `Legend`, `Facts`, `CardHead`, `Section` and the form controls in `src/forms` (`Checkbox`, `CheckboxGroup`, `RadioGroup`, `TextArea`, `Slider`, `Toggle`, `ToggleGroup`, `Label`, `Field`, `Fieldset`, `Combobox`, `TagsInput`, `CommandMenu`, `CommandPalette`, `Calendar`, `DatePicker`, `InputOtp`, `FileDrop`, `Rating`) live here. The rest of `packages/rove-web/src/ui` moves over in later steps.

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

Radii are given for a desktop, then for a phone or a touch screen, where `--radius-touch` raises them.

| What | Radius | Fill |
| --- | --- | --- |
| The page | none | `bg-canvas` |
| A card on the page | `rounded-panel` (12px, 20px) | `bg-panel`, no shadow, an edge in `outline-hairline outline-border` (it takes no width, so text in the card starts under the label above it) |
| A menu, popover, dialog or toast | `rounded-overlay` (12px, 16px); a one-line toast is a pill on a phone | `bg-popover`, `shadow-popover` or `shadow-dialog`, hairline in `border-border` |
| A row inside a list or a menu, a thumbnail | `rounded-item` (8px, 12px: the overlay radius minus 4px) | nothing at rest, `bg-accent` on hover, `bg-selected` when current |
| A button, select, chip, segment | `rounded-control` (8px, a pill) | `bg-control` with a hairline (`CONTROL_FILL` in `recipes.ts`) |
| A field | `rounded-control` (8px, a pill) | no fill, a hairline that turns `ring` while typing (`FIELD_EDGE`) |
| A switch, a radio or slider mark, an avatar, a count, a status badge | `rounded-full` at every size | by meaning |
| A button with only an icon | `rounded-icon` (round, unless the theme is square) | none, or `bg-control` |
| A field with more than one line | `AREA_ROUND` (8px, 16px) | same as a field |
| The picked one of a few | `rounded-control` | a `bg-raised shadow-knob` thumb that slides inside a `bg-control` track |

- A layer is its own warm fill plus a hairline. Never white or a cold grey to lift something off the page.
- One `primary` action per surface. `ink` is the current page in a navigation bar, or the main action where the brand colour already appears.
- A tint carries meaning: `bg-success/12 text-success`, `bg-destructive/10 text-destructive`. No colour for decoration.
- Focus is always visible: `outline-ring` on a button, a `border-ring` edge on a field.
- Control heights stay 24, 28 and 32px (`sm`, `md`, `lg`), because Rove's toolbars line up on them. `xl` (40px) is for a page's main action.

## Spacing and size

Every distance is a step of 4px, written with Tailwind's own scale. Nothing in `src/` uses a half step such as `1.5`, `2.5` or `3.5`.

| Step | Class | Where |
| --- | --- | --- |
| 4px | `1` | an icon and its label, a thumb inside its track, a row inside a menu |
| 8px | `2` | buttons side by side, a row's icon and its text, a row inside a card |
| 12px | `3` | the text of a row or a field from its own edge, parts of one group |
| 16px | `4` | the text of a card, a menu or a settings row from the edge, one group from the next |
| 20px | `5` | a sheet's text from the screen edge |
| 24px | `6` | a dialog's content from its edge |

| Height | Class | What |
| --- | --- | --- |
| 16px | `4` | a switch's knob, a badge on an icon |
| 20px | `5` | a chip, a switch, a count, a toast's close button |
| 24px | `6` | a small button, a thumb in a segmented track, a stepper in a number field |
| 28px | `7` | a button, an icon button, a keycap |
| 32px | `8` | a toolbar or form control, a row in a menu |
| 40px | `10` | a page's main action, a row or an icon button on a touch screen |
| 44px | `11` | anything pressed on a phone |
| 52px | `13` | a phone's bars and list rows |

Measure from the edge you can see. A surface with a hairline pads with `p-edge-N`, which is N steps minus the line, so its content sits N steps from the painted edge. Text inside a button or a field is the exception: it is counted from inside the control's 1px edge.

Content sits the same distance from all four sides of its container, measured to the letters and not to the line box: a menu's text is 16px from the top, the bottom and the sides. A dialog's title is trimmed to its capitals (`text-box`) so it starts 24px down, the same as it starts 24px in. Siblings of one level share one gap.

Radii nest: the inner radius is the outer one minus the gap between them. A block inside a card never goes below `rounded-item`.

| Outside | Gap | Inside |
| --- | --- | --- |
| a menu or popover, `rounded-overlay` (12px) | 4px (`p-edge-1`) | a row, `rounded-item` (8px) |
| a card, `rounded-panel` (12px) | 8px (`p-2`, or `p-edge-2` with a hairline) | a row or a thumbnail, `rounded-item` (8px) |
| a segmented track | 4px (`p-1`) | the thumb; the track's radius is the thumb's plus 4px |
| a field (32px) | 4px | a stepper (24px) |
| a one-line toast (36px) | 8px | its close button (20px) |

A pill or a circle stays round and takes no part in this, and so does anything a full corner radius away from the corner. A component writes no radius number: it uses the five names, or `calc(var(--radius-…) ± a step)`.

`rounded-item`, `rounded-overlay` and `rounded-panel` get continuous corners (`corner-shape: var(--corner-shape)`, `superellipse(1.25)`: a little squarer than an arc, so the radius still reads as its size) in a browser that draws them. The rule sits in `@supports`, so Safari and Firefox keep the plain radius. Pills and circles are left round.

2px is allowed in four places only: between rows stacked in a list and between segments in a track, between the two lines of one label, around the knob of a switch, and as room for a focus ring inside a scroller. Three things are sized by other rules: a glyph follows its text (10, 12, 14 or 16px), an unseen hit area grows a small control to 44px on a touch screen, and a task box in running text lines up with the letters beside it. A dialog's close button keeps a 3px overlap in a browser without `text-box`, and the distance a thumb moves under a press belongs to motion, not to spacing.

## Checking an install

`bun run try-install` builds the registry, serves it on localhost, installs every item into a new Vite + React + Tailwind v4 project, then type-checks and builds that project. It needs the network and takes about a minute, so `pre-pr` does not run it.

## Colours and motion

Components read shadcn's colour names plus eleven of ours (`subtle-foreground`, `border-strong`, `primary-soft`, `selected`, `success`, `warning`, `info`, `canvas`, `panel`, `raised`, `control`). Two registry items cover them:

- `theme` is what every component depends on. It adds the eleven names with defaults worked out from the project's own shadcn colours, and never sets a name shadcn owns, so a project keeps the theme it has. It also carries the control, row, overlay and panel radii, the `edge` spacing steps, continuous corners, the 12px and 13px text sizes, the hairline rule, the `touch`, `narrow`, `w-narrow`, `keyboard` and `short` variants, the 14px and 16px text sizes, the scrim colour behind a sheet (half-black unless the project sets `--scrim`) and the motion.
- `theme-rove` is Rove's own colours as a shadcn theme: light on `:root`, dark under `.dark`. A project without a shadcn theme installs it; a project with one can skip it. `packages/rove-web/test/rove-ui-theme.test.ts` fails when these values drift from Rove's bundled `claude` theme.

Rove's stylesheet does not take colours from here, a Rove theme sets them at run time. It does import `theme.css`, which `bun scripts/theme-css.ts` writes from the `theme` item: the motion, `border-hairline`, `outline-hairline`, `touch`, `w-narrow`, `keyboard` and `short`. Run the script after editing that item; the same test fails when the file is out of date. `narrow` is left out of `theme.css` because Rove's follows its own layout class, not the viewport.

## Motion and timing

Four curves, picked by what moves:

| What moves | Curve | Length |
| --- | --- | --- |
| Something arriving: a menu, a popover, a tip, a toast | `ease-arrive`, `cubic-bezier(0.22, 1, 0.36, 1)` | 140–180 ms |
| Something leaving | `ease-in` | 70–140 ms, always shorter than its entrance |
| Something moving in place: a thumb, a highlight, a fold, a sheet | `ease-snap`, `cubic-bezier(0.2, 0, 0, 1)` | 120–260 ms |
| Something that loops: a spinner, a shimmer | `linear` or `ease-in-out` | 1 s and up |

A menu grows from 0.96 along the way it opens and 0.99 across it, and its opacity is done by 60% of the way. Nothing overshoots. Every animation is off under `prefers-reduced-motion`.

The waits, in one place:

| Where | Wait |
| --- | --- |
| A submenu opens after the pointer rests on its row | 220 ms |
| A submenu stays while the pointer slides toward it, checked every 80 ms | 1200 ms at most |
| The first tip | 500 ms; the next within 400 ms shows at once; keyboard focus never waits |
| A busy button's dots, `Pending` bars and a `Skeleton` | 300 ms, so a quick answer never flashes them; the theme names it `animate-wait-in` |
| A toast | 4 s; 6 s when it has an action |
| An agent glyph changing state | 240 ms fade, then 420 ms to write a tick or a cross |

The theme also sets three things on the page itself: no grey box on a tap, a little air between Chinese and Latin text under `:lang(zh)`, `:lang(ja)` and `:lang(ko)`, and none of that air inside code and inputs. Mark a cut-off label with `data-tip` and `data-tip-cut` and its full text shows in a tip only while it is cut. A `title` that only repeats what its element says is held to the same rule. Tips open below the row they belong to. A label that can hold more than plain text takes the tip as a prop: `nameTip` on Message, `titleTip` on Plan, `summaryTip` on ToolCall, `labelTip` on ToolGroup, `tip` on Badge and Separator, `hintTip` on Stat.

Anything that scrolls takes `scrollbar-quiet`: a 10px lane with no track and a rounded thumb. Inside Rove the thumb follows Rove's own rule and shows only while the box scrolls; anywhere else it is always there.
