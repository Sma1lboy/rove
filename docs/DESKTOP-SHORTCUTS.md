# Desktop shortcuts

The desktop app uses the [web keybindings](KEYBINDINGS.md), with one macOS change: single-press `ctrl+<key>` chords become `cmd+<key>`, so `cmd+w` closes a tab or split instead of the window ([macOS desktop shortcuts](KEYBINDINGS-DESKTOP.md)).

The menu bar lists Rove actions with their live bindings (**Settings…** `⌘,`, **New Session** `⌘N`, **Close Tab**, **Search Commands…**, **Find Session…**, splits, **Inbox**, **Routines**, tab switches, and **Keyboard Shortcuts**). On macOS, right-click the Dock icon for **New Session**.

Folders work the way they do in other desktop apps. **+ Open folder…** in New session opens the system's folder panel. Dropping a folder on the window, or on the Dock icon on macOS, opens New session in that folder.

- **macOS:** `cmd+plus`, `cmd+-` and `cmd+0` zoom; `cmd+shift+w` or the red button closes the window and keeps the app and bridge in the Dock; `cmd+q` quits the app and stops its bridge.
- **Windows and Linux:** standard platform shortcuts (including `ctrl+±` for zoom); closing the last window quits the app.

In both cases, the shared daemon keeps running.
