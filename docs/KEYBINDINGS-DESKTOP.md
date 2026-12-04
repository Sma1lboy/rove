# Rove Desktop on macOS

On macOS Desktop, every one-press `ctrl+<key>` shortcut becomes `cmd+<key>`: `cmd+t`, `cmd+w`, `cmd+]` / `cmd+[`, `cmd+1`…`cmd+9`, `cmd+\`, `cmd+=`, `cmd+pageup` / `cmd+pagedown`, and dialog shortcuts (`cmd+s`, `cmd+f`, `cmd+a`). `cmd+k` opens search, `cmd+,` opens Settings, and `cmd+n` opens New session. All four (`cmd+k`, `cmd+,`, `cmd+n`, `cmd+t`) work inside text fields, and the menu bar reflects live shortcut changes from Settings.

- The prefix stays `ctrl+a`.
- `ctrl+c` interrupts the engine (or copies a selection); `cmd+c` copies.
- `cmd+q` quits the app (`ctrl+q` is unused); **Close Window** moves to `cmd+shift+w`.
- Hold Command instead of Ctrl to open the direct-shortcut guide.
- Unclaimed `ctrl` chords (including `ctrl+w` and `ctrl+e`, which is unbound on all platforms) pass to the embedded terminal.

Shortcuts recorded with Command in **Settings → Keys** save as `ctrl+<key>` in `~/.rove/settings/keybindings.yaml` so one file works across macOS Desktop (`cmd`), Linux/Windows Desktop, web, and TUI (`ctrl`).
