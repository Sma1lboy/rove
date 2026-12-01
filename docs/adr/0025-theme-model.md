# ADR 0025 — Theme model, color math, packages, and terminal import

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-core/src/theme/` owns the OpenTUI-free theme definitions, color parsers, OKLCH math, validation, theme-package loading, and local terminal-scheme import shared by the TUI, CLI, bridge, and web client. These rules were comments in that code until ADR 0004 moved them here. User-facing theme and package formats live in [`docs/themes.md`](../themes.md), and TUI OpenTUI resolution lives in [ADR 0012](./0012-tui-host-theme-and-dialogs.md).

## Decision

### Palette resolution and color math (`bundled.ts`, `color-literal.ts`, `color-math.ts`, `hex.ts`, `palette-hex.ts`, `schema.ts`, `theme-data.ts`, `terminal-colors.ts`)

1. `BUNDLED_THEMES` (`bundled.ts`, re-exported via `theme-data.ts`) is the single owner of static theme JSON imports and bundled names. Off-render callers and CLI commands read it without loading OpenTUI, and `hasBundledTheme` checks only this list while the live provider checks bundled plus user themes.
2. `parseRgbLiteral` (`color-literal.ts`) accepts only comma-separated `rgb()`/`rgba()` with 0–255 integers and 0–1 alpha, returning `null` for out-of-range values rather than clamping. `badRgbLiteral` (`schema.ts`) rejects anything matching `isRgbLiteral` that fails to parse, so a typo like `rgb(300, 0, 0)` reports an error instead of falling through to a `defs` lookup and rendering black.
3. `validateTheme` (`schema.ts`) checks shape without requiring every slot or predeclared `defs` names, and accepts extra keys inside `{ dark, light }` objects. Sparse user themes rely on `resolveTheme` fallbacks, and extra variant keys keep older binaries forward-compatible.
4. `resolveThemeSlotHex` (`hex.ts`) returns `null` for missing, circular, transparent, or malformed slots and strips alpha to 6-digit `#rrggbb` (`normalizeHex`, `rgbToHex`), whereas `paletteInks` (`palette-hex.ts`) mirrors `resolveTheme` fallbacks (black for missing/circular, magenta for malformed hex). External stylers skip unresolvable slots rather than painting black, while web/bridge ink helpers must match the TUI.
5. `ensureContrastInts` (`color-math.ts`) lightens text whenever background luminance is at or below `MID_HOST_LUMINANCE` (0.5) and darkens only on light hosts, binary-searching for the smallest HSL lightness shift that meets `minRatio`. Darkening on a mid-tone host sinks text below opaque dark panels.
6. `taskColorInts` (`color-math.ts`) draws task hues from `DARK_HUES` (omitting muddy yellow-green 94–138° and glaring cyan 158–200°) or `LIGHT_HUES` (195–330°), strips `SEMANTIC_GUARD_DEG` (25°) plus `GUARD_SLACK_DEG` (2°, covering 8-bit rounding) around `success`/`warning`/`error` before hashing (`taskHue`), and transfers the accent's position relative to its own `oklchCusp` to the target hue's cusp. Filtering before hashing spreads ids evenly instead of piling them on band edges, and cusp-relative lightness keeps amber and yellow vivid instead of muddy while clearing `MIN_CONTRAST` (3).
7. `hash` (`color-math.ts`) combines djb2 with murmur3's finalizer so task hues stay stable across restarts and ids differing by one character land far apart.
8. `readPersistedTerminalDefaultColors` (`terminal-colors.ts`) maps `themeMode: "auto"` to `"dark"` for headless launches. There is no attached terminal to answer an OSC 11 query; a TUI-attached tab sends its resolved mode instead.

### Disk loading, installation, and theme packages (`name.ts`, `loader.ts`, `install.ts`, `package/*`)

9. `isThemeName` (`name.ts`) guards every user-theme path under `userThemesDir()`. Because `join()` resolves `..`, an unchecked name passed to remove or install could read or unlink files outside the themes directory.
10. `scanUserThemes` and `loadUserThemes` (`loader.ts`) run synchronously, never create the themes directory, never throw on missing or broken entries, and let a package directory override a plain `<name>.json` and any user theme override a bundled name. Boot must populate themes before `ThemeProvider` mounts without crashing on a bad file or creating empty state directories on fresh installs.
11. `parseThemeSource` (`install.ts`) treats any input starting with `{` as JSON rather than falling through to a terminal scheme parser, so a broken theme JSON reports its JSON error instead of a misleading scheme failure. `writeUserTheme` re-serializes validated JSON to strip BOM and irregular whitespace.
12. `installThemePackage` (`install.ts`) treats an existing `<name>.json` as an overwrite collision when installing package `<name>/` (because the package shadows it at load time), and `installThemePackageBundle` unpacks into a scratch directory and re-checks `isComponentPath` at write time so bundles pass the exact same validation and no-clobber rules as local directories.
13. `loadThemePackage` (`package/loader.ts`) stays Node/Bun-only while `package/index.ts`, `slots.ts`, `slot-data.ts`, `types.ts`, `manifest.ts`, and `engine-colors.ts` stay browser-safe with zero filesystem imports. `resolveComponent` checks both lexical `resolve` and `realpathSync` against the package root so symlinks cannot escape.
14. `rawTextEntry` (`package/loader.ts`) scans `components/` script files for `<input>`, `<textarea>`, or `contenteditable` while skipping lines starting with `//`, `*`, or `/*`, so comments warning authors against raw inputs do not trip the rejection.

### Local terminal detection and scheme conversion (`terminal-detect.ts`, `terminal-parsers.ts`, `terminal-toml-lua.ts`, `terminal-scheme.ts`)

15. `parseAlacrittyToml` and `parseWeztermLua` (`terminal-toml-lua.ts`) parse configs statically with zero external dependencies and never execute Lua or spawn a terminal process. Untrusted or side-effecting shell/Lua configs must not run during theme detection.
16. `detectLocalTerminalThemes` (`terminal-detect.ts`) probes Ghostty XDG paths (`config`, `config.ghostty`) before macOS Application Support, merges Ghostty's referenced `theme` under inline config keys so inline overrides win, and loads Kitty's `current-theme.conf` only when `include` did not already pull it in while keeping `kitty.conf` settings on top. `parseGhosttyConfig` (`terminal-parsers.ts`) strips Ghostty's leading `?` on optional includes and clears accumulated `fontFamily` on an empty `font-family =` assignment.
17. `themeFromTerminalScheme` (`terminal-scheme.ts`) prefixes every generated `defs` entry with `scheme.` (`ref`) and omits roles whose ANSI colors were absent while still writing declared `terminal*` ANSI 0–15 slots. A def named like a slot such as `background` or `border` would resolve as a circular reference, and omitting absent roles lets the theme's own fallbacks apply.

## Consequences

Headless `rove api` launches under `themeMode: "auto"` always seed dark default terminal colors until a TUI attaches. `rawTextEntry` checks line-by-line regexes rather than a full JS parser, so unusual multi-line `createElement` calls could slip past it while normal JSX and single-line calls are caught.
