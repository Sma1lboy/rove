# Import and share themes

Import colors and fonts from Ghostty, Kitty, Alacritty, or WezTerm, or install themes and packages shared from a URL.

## Import from your terminal

Rove reads colors and `fontFamily` directly from local terminal configs without running Lua or launching the terminal:

| Terminal | Config files read |
|---|---|
| **Ghostty** | `~/.config/ghostty/config`, `config.ghostty`, macOS Application Support |
| **Kitty** | `~/.config/kitty/kitty.conf`, `current-theme.conf` |
| **Alacritty** | `~/.config/alacritty/alacritty.toml`, `~/.alacritty.toml`, Windows `%APPDATA%` |
| **WezTerm** | `~/.wezterm.lua`, `~/.config/wezterm/wezterm.lua` |

Import via `rove theme import [ghostty|kitty|alacritty|wezterm]`, `rove api theme-import --terminal <name>`, TUI **Settings → General → Appearance → Theme**, or web **Settings → Appearance → Theme → From your terminals**.

`rove theme add <path>` also imports standalone Ghostty, Kitty, Alacritty TOML, WezTerm, or Xresources files (requiring at least `background` and `foreground`).

## Hosted themes and sharing

Eleven additional themes are hosted at `rove.run/themes`: `catppuccin`, `dracula`, `eigengrau`, `everforest`, `gruvbox`, `kanagawa`, `nord`, `opencode`, `osaka-jade`, `rose-pine`, `solarized`.

```bash
rove theme add https://rove.run/themes/gruvbox.json --use
rove theme add https://rove.run/themes/zen.package.json --use
```

Web Settings → Appearance lists hosted themes and packages (`pkg`) with hover preview and one-click install. To share your own plain theme, push the JSON to GitHub and share `rove theme add <raw-url>`.

To host a theme package as a single file, wrap it in a **package bundle** (max 64 files, 1 MB total; all files under `components/`):

```json
{
  "rovePackage": 1,
  "name": "receipt",
  "theme": { "description": "…", "defs": {}, "theme": {}, "slots": {} },
  "files": { "components/LineItem.tsx": "import React from \"react\"\n…" }
}
```
