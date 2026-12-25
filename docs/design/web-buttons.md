# Buttons in rove-web

Status: the rules in force for rove-web, from the December 2026 button survey. Pages that predate them are being
moved over; `scripts/web-ui-gate.mjs` keeps new code inside them.

A bordered text button (`<Button tone="neutral">`, `tone="dangerQuiet"`) reads as "press me next". When one sits on
every row, card and panel head, nothing reads as next. The Files panel (`PaneHead`, `PaneLine`, `PaneSection` in
`packages/rove-web/src/ui/shell/pane.tsx`) is the example to copy: one left line, one right line, icon buttons in one
column, no boxes.

## Which kind to use

| Kind | Use it for | Limit |
| --- | --- | --- |
| Solid primary | The page's main action (New routine, New bot) | One per screen. A dialog counts separately, also one |
| Boxed (`neutral`) | See the list below | One per row |
| Icon | Tools in a panel or page head, actions at the end of a row | Needs `title` and `aria-label`. Icons in one row share one right line |
| Text (`variant="link"`) | Low-use actions inside a row, and "add one" (+ Add, Change, Go back, Check again) | One per row, at its end |
| Whole row | The row is the place to go or the answer to pick (list rows, ask-card options, Add a machine) | The row shows it can be pressed: a fill or a trailing arrow, plus hover, pressed and focus states |
| Behind "⋯" | The third and later action on one object, and every management action (Rename, Remove, Disconnect, Repos) | The menu opens under its button |

A boxed button stays in these places only:

1. The foot of a dialog or form (Cancel and other secondary choices).
2. `ConfirmInline`.
3. The one labelled next step in a detail head or card (Run now, Install, Retry).
4. A filter in a toolbar next to a `Select` or search field (`size="lg"`).
5. A chat card's own controls (Copy, Back / Next).
6. The single action of an empty state or a failed read.

## Other rules

- On and off is a `Switch` with its state in words beside it ("Paused"). Colour alone does not say it.
- One of two or three is a `Segmented`, never two buttons.
- A recommended choice gets a star and bold text, not a border. A label that already says "(Recommended)" loses
  those words and gets the star.
- A destructive action is not red and not boxed at rest. It is the last item behind "⋯", or red text at the end of a
  row. Pressing it asks first, and only the confirmation uses solid red.
- Phone: the main action sits in the bottom bar and a page head holds icons only. A text action in a row keeps its
  text. Every target is at least 44px high with 8px between neighbours. Menus and confirmations rise from the bottom.
- No new shortcuts come with any of this.

## Menus

`openMenu(e, items)` (`packages/rove-web/src/ui.ts`) is the one way to open a menu from an event. A right-click opens
it at the pointer. A press on a button, by mouse or keyboard, opens it under that button, with its right edge on the
button's right edge when the button sits in the right half of the window.

## What the gate enforces

`scripts/web-ui-gate.mjs` reads the files a pull request changes under `packages/rove-web/src` (not `ui/`, `gallery/`,
`demo/` or `wall/`). It compares each file with its version on the base branch, so what is already there may stay
and may shrink, but not grow. There is no list of exempt files to maintain.

| Check | Fails when |
| --- | --- |
| Icon buttons are named | A `variant="icon"` button on a changed line lacks `aria-label` or `title` |
| No red at rest | A file without a `DialogShell` gains a `tone="danger"` or `tone="dangerQuiet"` button |
| One main action | A file without a `DialogShell` gains a `tone="primary"` button beyond its first |
| No boxes in rows | A file that uses `PaneLine` / `PaneHead` / `PaneSection` or `pgRowClass` gains a boxed button |

A real exception carries `ui-ok: <reason>` on the line where the tag ends.

## Checks still to write

These need the running page, so they belong in the `web:align` demo walk:

- Outside a dialog, at most one visible solid primary button per screen.
- Outside a dialog foot and `ConfirmInline`, at most one boxed button per row.
- At 390 wide, every pressable element is at least 44px high.
