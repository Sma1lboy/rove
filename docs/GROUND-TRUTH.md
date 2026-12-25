# Ground truth

Rove checks its terminal UI against two committed references: golden text files compared byte for byte, and screenshots of the real TUI from a fixed 1280×800 browser page. Render tests, mocks, and screenshots from your own terminal are supporting checks, not the reference.

## Where it lives

| Reference | Files | Run with |
| --- | --- | --- |
| Row-state golden | `packages/rove/test/golden/sidebar-row-state.golden.txt` | `bun run test:fast` (vitest) in `packages/rove` |
| Sidebar frame goldens | `packages/rove/test/render/golden/*.frame.txt` | `bun run test:render` in `packages/rove` |
| Shared golden helper | `packages/rove/test/golden/golden-file.ts` | used by both |
| Visual harness | `packages/rove-harness` (`/harness` page, PTY sidecar, `e2e/`) | `bun run visual`, `visual:serve`, `visual:dev`, `visual:shot` |

## Golden files

A golden is a plain text file that a test generates and compares against the committed copy. That committed file is the spec: any behavior change shows up as a diff in the pull request.

- **Header.** Every golden starts with a `#` title line and `# GENERATED — do not hand-edit. Regenerate: ROVE_UPDATE_GOLDEN=1 <test command>`.
- **Row-state golden.** `sidebar-row-state.test.ts` runs `buildSidebarRowView` on every input combination and writes one line per case. Inputs sit to the left of `|`, and the output (title, glyph, tone, loading flag, and subtitle) sits to the right. It covers:
  - daemon row status × deletion phase (claude cross product)
  - vendor-sensitive subtitles
  - rows without a stored branch, resolved from the checkout
  - engine-owned spinner frame sets and the `withSpinnerFrame` overlay
  - `rowIsLoading` matching the view's own `loading`
  - subagent marks
  - subtitle truncation budget
  - persisted `TaskStatus` × daemon row status, and board status never reaching the rail
  - PR chip order: conflict, then failing, then passing
  - `tabRowActivity`: which entry a tab row can read
- **Frame goldens.** `sidebar-frames.test.tsx` renders the real `SidebarTree` at 30×22 cells for each scene in `sidebar-scenes.tsx`, wrapping the captured frame in `|` borders. Scenes cover every session state (running, idle, turn complete, error, permission needed, rate limited), tab rows, child sessions, long labels, search, move mode, the recent-jump row, Ungrouped rows, machine rows, worktree chips, and the empty rail.

### Rules

| Rule | What the code does |
| --- | --- |
| Missing golden fails | `matchGolden` returns `missing golden <path>` and never creates the file on a normal run |
| Updates are explicit | Only `ROVE_UPDATE_GOLDEN=1` writes the file |
| Mismatches name the lines | Failures print expected vs actual line counts and up to 12 differing lines |
| Environment is pinned | Both tests set the locale to `en`; the frame test also sets the platform to `linux` |
| Only animation is masked | In frames, spinner and braille glyphs become `~`; every other cell stays exact |

### Example

```text
# sidebar frame: task-running
# a live turn — the glyph cell animates, so it is masked; everything AROUND it is still locked
# 30x22, spinner glyphs masked as ~
# GENERATED — do not hand-edit. Regenerate: ROVE_UPDATE_GOLDEN=1 bun run test:render
|                              |
|  [ rove ]                    |
|                              |
|  New session               + |
|  Kanban                      |
|  Routines                    |
|  Issues                      |
|                              |
|  rove                        |
|  alpha                     ~ |
|  Claude · working · 22m      |
```

### Updating a golden

```bash
cd packages/rove
ROVE_UPDATE_GOLDEN=1 bun run test:fast     # row-state golden
ROVE_UPDATE_GOLDEN=1 bun run test:render   # frame goldens
git diff test/golden test/render/golden
```

Read every changed line before you commit. If you cannot explain a change, treat it as a bug.

## Visual ground truth

For visual checks, the reference is the real OpenTUI process rendered in a fixed-size browser window:

```text
Chromium 1280×800 → /harness → xterm.js → PTY sidecar → isolated dev:sandbox → OpenTUI
```

- **Viewport.** `playwright.config.ts` and `visual-shot.ts` both default to 1280×800. `visual:shot` accepts `--width`, `--height`, and `--scale`, though reference shots use the defaults at scale 1.
- **Fixture.** The PTY sidecar uses an isolated sandbox home with a seeded fixture instead of your `~/.rove`. Ports start at `ROVE_VISUAL_PORT_BASE` (default `5273`).
- **What it proves.** This checks browser input and rendering through xterm.js, the PTY sidecar, and the real OpenTUI process. Because the PTY sidecar reads its launch command from `ROVE_PTY_DEV_COMMAND`, it does not cover the production session-to-PTY launch path.

### Commands

| Command | Use |
| --- | --- |
| `bun run visual` | Full isolated run from a clean fixture; use it to accept a change |
| `bun run visual:serve` | Start the servers and fixture and keep them running |
| `bun run visual:dev` | Run a fast check against a running `visual:serve` |
| `bun run visual:shot -- <keys…>` (in `packages/rove-harness`) | Press keys, take one screenshot, and print the PNG path |

```bash
bun run visual:serve                                        # once, keep it running
cd packages/rove-harness && bun run visual:shot -- ctrl+a 1  # Kanban
cd packages/rove-harness && bun run visual:shot -- --out=shot.png
```

`visual:shot` accepts key tokens, `text:…` to type, and `wait:<ms>`. Stop `visual:serve` before running `bun run visual`, because `bun run visual` refuses to reuse a running server. Set `ROVE_VISUAL_FRESH=1` to rebuild the fixture.

## Related pages

- [TUI](TUI.md)
- [Keybindings](KEYBINDINGS.md)
- [Troubleshooting](TROUBLESHOOTING.md)
- Contributor detail: [`docs/HARNESS.md`](https://github.com/Sma1lboy/rove/blob/main/docs/HARNESS.md)
