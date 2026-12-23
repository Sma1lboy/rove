# ADR 0005 — Keymap dispatch rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-client/src/keys/` is the keymap shared by the TUI, the web bridge and the browser. These rules were comments in that code until ADR 0004 moved them here. Chord placement is in [`docs/design/keybinding-decisions.md`](../design/keybinding-decisions.md); this page is how a keypress finds its handler.

## Decision

### From key event to chord (`keymap-match.ts`)

1. `matchKey` is the only place a chord string is built. Modifier order is `ctrl`, `cmd`, `alt`, `shift`; `MOD_ORDER` in `keymap-overrides-parse.ts` must match it, because an override has to equal the string `matchKey` builds.
2. `super` becomes `cmd+`; `meta` or `option` becomes `alt+`. OpenTUI reports Option as `meta` (`ESC k`, and `ESC [107;3u` over kitty), and a forwarded Command key arrives only over the kitty protocol, as `super`. The two stay apart so a leaked Cmd chord cannot fire an Option binding.
3. The order of the returned candidates is the precedence: `shift+z` before `z`, so `Z` can be bound on its own while bare-letter bindings still catch it. Registration order inside an entry decides nothing.
4. With a modifier held, only the prefixed forms are returned. A bare `k` binding must not catch `ctrl+k`.
5. Without the kitty protocol, `ctrl+h` and `ctrl+j` arrive as bytes 0x08 and 0x0a and parse as backspace and linefeed; they are mapped back. The Backspace key sends 0x7f, so it is never mapped.
6. `ctrl+shift+c` is produced only when the event came over kitty; a legacy terminal sends the same byte as `ctrl+c`. For the same reason `normalizeChord` rejects shift combined with another modifier on a single character.

### The binding stack (`keymap-dispatch.ts`, `keymap-reachability.ts`)

7. Entries are last-in first-out. One keypress fires at most one binding, and a hit calls `preventDefault` so OpenTUI's own widgets do not also get the key.
8. A `modal` entry stops the walk when none of its bindings matched, without `preventDefault`: nothing under a dialog is reachable, and the dialog's focused input still gets the key.
9. `modalOwner` / `modalMember` fix where a dialog's barrier sits: `insertRegistration` puts the owner below the lowest member of its scope, so members win over the barrier whichever order React commits effects in.
10. Dispatch walks a snapshot of the stack taken at entry, because a handler can mount or unmount components that change it. A dispatch started from inside a handler is dropped.
11. Handlers that serve two directions read `slot` (the index of the matched chord in the binding's `keys`), never `event.name`. This is what lets a user rebind `sidebar.nav`. `SLOT_CONTRACTS` in `keymap-overrides.ts` says what each position means; an override for such an id is applied whole or not at all, because dropping one chord shifts every later slot.
12. Two enabled entries on one chord are a bug (the `ctrl+w` split-close against tab-close case): the two must gate each other so one is live. `warnShadowedMatch` reports it only under `ROVE_DEV=1`, since it reads every lower config and the hot path may read one.
13. `findBinding` uses an id → row index built once. Overrides change rows in place and never add or remove them. A linear scan was about 1,400 comparisons per keypress.

### The prefix

14. The first stroke belongs to Rove everywhere, including over the terminal. A sequence armed outside the terminal cannot finish inside it, and the reverse.
15. Escape cancels an armed sequence and does nothing else. A second stroke that matches nothing is consumed, so it cannot type into an input or the terminal.
16. The HUD lists direct chords only when they have a real modifier: bare letters and `shift+letter` are typing.
17. The HUD module owns no timers; the overlay enforces expiry using `prefixHudClock()`. Tests install a manual clock, because real timers lose to a busy event loop and the armed prefix cancels itself after `timeoutMs`.

### Overrides (`keymap-overrides*.ts`, `keybindings.ts`)

18. Live reload restores the defaults captured at module load and then applies the file again, so the result is defaults plus the current file.
19. `defaultChordsOf` reads those captured defaults, not the live row. `RESERVED_GLOBAL_CHORDS` derives from it, so a user override never changes which chords the terminal swallows.
20. A bare single character is refused on the `global`, `workspace` and `terminal` scopes, where it would steal typed text. `shift+<char>` counts as bare. A row marked `bareKeys` is exempt: it is live only where nothing is typed.
21. A platform section replaces the same id's base entry whole. One bad chord in a list drops that chord and keeps the rest.
22. Conflicts are reported only for chords an override introduced. Default pairs on one chord (`sidebar.select` and `sidebar.search.submit`) are gated by mode on purpose.
23. A row with no chords left loses its `hint`: a legend showing a dead chord is worse than none.
24. Mod chords have no defaults. A chord that collides with a built-in one is applied with a warning; that placement is the user's call.
25. Left and right modifier keys cannot be told apart by terminal protocols, so there is no `lctrl` syntax.

## Consequences

No default binding uses `alt+`, but a user override can. With a terminal focused, `alt+<key>` goes to the program in it, like every other unreserved chord, so such an override fires only outside the terminal.
