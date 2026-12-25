# Rove Desktop on macOS

On macOS Desktop, every one-press `ctrl+<key>` shortcut becomes `cmd+<key>`: `cmd+t`, `cmd+w`, `cmd+]` / `cmd+[`, `cmd+1`…`cmd+9`, `cmd+pageup` / `cmd+pagedown`, and dialog shortcuts (`cmd+s`, `cmd+f`, `cmd+a`). `cmd+k` opens search, `cmd+,` opens Settings, and `cmd+n` opens New session. All four (`cmd+k`, `cmd+,`, `cmd+n`, `cmd+t`) work inside text fields, and the menu bar reflects live shortcut changes from Settings.

Actions that only had a function key or a bare key also get a Mac key. The old key still works.

| Mac key | Action | Also |
|---|---|---|
| `cmd+d` | Split right | `cmd+\` |
| `cmd+shift+d` | Split down | |
| `cmd+alt+down` | Focus the next split | `F3` |
| `cmd+alt+right` / `cmd+alt+left` | Focus the next / previous pane | `F4`, `ctrl+a` `l` / `h` |
| `ctrl+tab` / `ctrl+shift+tab` | Next / previous tab | `cmd+]` / `cmd+[` |
| `cmd+shift+i` | Rename the tab or split | `F2` |
| `cmd+/` | Keybindings help | `F1` |
| `cmd+j` | Jump to the next session that needs you | `F7` |
| `cmd+f` | Search sessions, from any pane | `/` in the sidebar |
| `cmd+p` | Open a file by name or path (proposed) | `ctrl+a` `g` |
| `cmd+shift+f` | Search text in files (proposed) | `ctrl+a` `shift+f` |
| `cmd+backspace` | Remove the session under the sidebar cursor | `d` |
| `cmd+alt+r` | Reset the terminal | `F5` |
| `cmd+plus` / `cmd+-` / `cmd+0` | Zoom in / out / actual size | |

`cmd+=` no longer splits: it zooms in, as in other Mac apps. `cmd+shift+d` and `cmd+shift+i` are built in only. Settings cannot record Shift with Command and a letter, because the shared keybindings file has no such key.

- Both Shift keys together, from any app, capture that window into Rove when [SnapShot](DESKTOP.md#snapshot-macos) is on (off by default; the pair can be Control, Option or Command instead).
- The prefix stays `ctrl+a`.
- `ctrl+c` interrupts the engine (or copies a selection); `cmd+c` copies.
- `cmd+q` quits the app (`ctrl+q` is unused); **Close Window** moves to `cmd+shift+w`.
- Hold Command instead of Ctrl to open the direct-shortcut guide.
- Unclaimed `ctrl` chords (including `ctrl+w` and `ctrl+e`, which is unbound on all platforms) pass to the embedded terminal.

Shortcuts recorded with Command in **Settings → Keybindings** save as `ctrl+<key>` in `~/.rove/settings/keybindings.yaml` so one file works across macOS Desktop (`cmd`), Linux/Windows Desktop, web, and TUI (`ctrl`).
