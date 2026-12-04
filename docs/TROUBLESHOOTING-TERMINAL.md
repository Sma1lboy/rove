# Terminal, mouse and keys

Fixes for SSH clipboard copy, right-click interception, kitty keyboard shortcuts, and mouse wheel routing.

## Copy from the embedded terminal doesn't reach my clipboard (especially over SSH)

Rove captures drag-selection and copies via both the local clipboard tool (`pbcopy`/`wl-copy`/`xclip`/`xsel`) and **OSC52**. Over SSH, only OSC52 reaches your local machine, so your local terminal must allow OSC52 clipboard writes:

| Local terminal | OSC52 setting |
|---|---|
| iTerm2 | Settings → General → Selection → *"Applications in terminal may access clipboard"* |
| Ghostty | Allowed by default (`clipboard-write = allow`) |
| kitty / WezTerm | Allowed or prompt (configurable) |
| Terminal.app (macOS) | Unsupported; use another terminal or bypass below |

Inside remote `tmux`, enable forwarding in `~/.tmux.conf`:

```tmux
set -g set-clipboard on
```

**Bypass anywhere:** hold **Option** (macOS) or **Shift** (Linux) while dragging to use your terminal's native selection.

## Right-click opens my terminal's menu instead of Rove's

Some terminal emulators (such as iTerm2) intercept right-click before apps receive mouse events:

- **iTerm2:** Settings → **Pointer** → enable *"Ctrl-click reported to apps, does not open menu"*, then use **Ctrl+left-click** for Rove's menu (or rebind right-click under *Mouse Button Actions*).
- **Keyboard fallback (every terminal):** use direct row shortcuts (`r` rename, `d` delete, etc.; see [Keybindings](KEYBINDINGS.md)).

## Holding ctrl does not open the direct-shortcut guide

Hold-to-reveal requires kitty keyboard protocol modifier events (supported in iTerm2 3.5+, kitty, Ghostty, and WezTerm; unsupported in Terminal.app, xterm.js, and inside `tmux`).

Run `rove doctor` to check terminal support. All regular shortcuts keep working even when hold-to-reveal is unavailable.

## Mouse wheel in the embedded terminal

Wheel routing follows three rules (TUI and web):

1. Fullscreen app with mouse tracking (`vim`, `less --mouse`, Claude transcript) → forwarded to the app.
2. Fullscreen app without mouse tracking → sends 3 arrow keys per tick.
3. Normal screen → scrolls Rove's scrollback (same as `ctrl+pgup` / `ctrl+pgdn`). Hold `shift` to forward the wheel to an inline mouse-tracking app (such as `fzf`).

If scrolling does nothing in a fullscreen app, check the app's own mouse setting (e.g. `:set mouse=a`). If a fullscreen app lost wheel support after reopening a tab on an old PTY host (pre-0.9.238), run `rove reset` once sessions finish.
