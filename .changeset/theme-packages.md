---
"@sma1lboy/rove": patch
---

[tui][web] Themes and theme packages are one thing now. A theme is still `~/.rove/themes/<name>.json`; a theme package is `~/.rove/themes/<name>/theme.json` plus `components/`, with the same palette and optional `layout`, `slots` and `engineColors`. Both show in the one theme picker and in `rove theme list`, and `rove theme add <directory>` installs a package. The TUI draws a package's colours and says its layout and components draw in the web client; the web draws all of it. A package that does not load falls back to the default theme with the reason shown. This replaces the separate appearance packs: `~/.rove/appearances/` and `appearance.json` are no longer read.
