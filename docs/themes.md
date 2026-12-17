# Themes

A **theme** is one JSON file of colors. A **theme package** is a folder that adds layout rules, slot layouts, and custom React components. Both live in `~/.rove/themes/` and appear in the same picker.

![Settings → Appearance showing Dark/Light/Auto mode, the four bundled themes, and hosted themes and packages from rove.run](assets/reference/settings-appearance.png)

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

Rove bundles five themes: `claude` (default), `conductor`, `flexoki`, `skylight`, and `tokyonight`. Eleven more themes and seven packages are hosted at [rove.run/themes](https://rove.run/themes).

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

## Troubleshooting

- **Theme missing:** check `rove theme list` for the directory path and `.json` extension.
- **Terminal config not detected:** run `rove theme import --list`; configs need at least `background` and `foreground`.
- **Theme marked `[broken]`:** `rove theme list` and `rove doctor` print the exact rejection reason.

## In this section

- [Theme packages](THEME-PACKAGES.md)
- [Import and share themes](THEME-IMPORT.md)

## See also

- [Configuration](CONFIGURATION.md)
- [Web client](WEB.md)
- [Mod authoring](MOD-AUTHORING.md)
