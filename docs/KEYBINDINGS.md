# Keybindings

Press `F1` inside Rove for the live keymap, including your overrides.

![Pressing ctrl+a arms the prefix for 5 seconds; pressing a bound key runs the command, while esc or timeout cancels it](assets/reference/prefix-chord.svg)

## How keys work

Keys follow three patterns, scoped either Rove-wide or to the focused pane:

| Pattern | Example | Used for |
|---|---|---|
| Bare letter | `n`, `d`, `r` | Focused-pane actions (not while typing) |
| One press | `ctrl+t`, `ctrl+w` | Frequent global actions |
| Prefix sequence | `ctrl+a` then `i` | Less frequent commands |

Inside an embedded terminal, unclaimed keys pass straight to the engine. `ctrl+a` still works there; press `ctrl+q` to return focus to the sidebar. On macOS, `cmd+backspace` there deletes to the start of the line and `ctrl+backspace` deletes the previous word, as in a native terminal.

Press the same prefix twice in a focused terminal (by default, `ctrl+a` then `ctrl+a`) to send it once to the app. An explicit prefix binding takes precedence. Other unbound second strokes dismiss the guide silently.

Tapping the prefix opens the command guide and marks on-screen buttons with their shortcuts. Switch **Settings → Keybindings → Prefix tap** to **Complete guide only** to hide those badges.

## Search actions

Press `ctrl+a` `/` (`cmd+k` on macOS Desktop) to open the command palette: search available actions, session titles, and conversation text (2+ characters). Query words can come in any order. Inside `F1` help, press `/` to filter bindings. In the sidebar, `/` searches sessions.

## The prefix

Tap `ctrl+a`, then press the second key within 5 seconds. Press `esc` to cancel.

| Sequence | Action |
|---|---|
| `ctrl+a` `/` | Open command palette |
| `ctrl+a` `f` | Fork child session in new worktree (up to 5 attempts) |
| `ctrl+a` `c` | Continue chat in another engine (same directory) |
| `ctrl+a` `i` | Open Inbox |
| `ctrl+a` `tab` | Switch to previous session |
| `ctrl+a` `h` / `l` | Move focus left / right across panes |
| `ctrl+a` `o` | Open session directory in your editor |
| `ctrl+a` `m` | Reorder sidebar rows |
| `ctrl+a` `n` / `t` | New session |
| `ctrl+a` `q` | Focus sidebar |
| `ctrl+a` `w` | Close active split or tab (works in browsers too) |
| `ctrl+a` `1` / `2` / `3` | Kanban / Routines / Issues (when mod installed) |
| `ctrl+a` `z` | Toggle Files pane |
| `ctrl+a` `g` | Web and desktop: open a file by name or path |
| `ctrl+a` `shift+f` | Web and desktop: search text in files |
| `ctrl+a` `,` | Open Settings |
| `ctrl+a` `k` | Pull failing PR check logs into engine |
| `ctrl+a` `u` | Merge base branch into worktree |
| `ctrl+a` `r` | Redraw screen, or refresh Rove when daemon is outdated |

`ctrl+a` `c` forks natively for Claude and Codex and hands off transcripts for other built-in engines ([Engines](./ENGINES-RESUME.md#resuming-and-forking)).

In Continue and Run again, use `tab` or `shift+tab` to switch between the editable brief and the controls. In Continue, Fork and the Kanban issue dialog, `tab` also stops at **Model** (`↑`/`↓` pick, or type) and **Effort** (`←`/`→`). In Continue, `ctrl+e` cycles engines. Press `esc`, click outside or choose **Keep draft** to put an edited handoff away. Return to its source tab and click **Resume handoff** or use `ctrl+a` `c`; it is there after a restart too. Sending it or emptying the text clears it. Choosing a chip only selects the target. Press `enter` to confirm or `esc` to leave. Same-engine native forks keep history without sending a brief. `ctrl+a` `f` opens Fork with its branch and attempt controls.

In the web Continue draft, press `enter` to send or open the engine picker if no destination is selected. Use `shift+enter` for a line break. While composing text, `enter` confirms the input method candidate.

When the daemon runs another version, `ctrl+a` `r` relaunches the TUI, and restarts the daemon when that is the older one (live sessions survive).

In the message box of a web chat, `alt+enter` (`⌥ Enter` on macOS) stops the running turn and sends the message now. The other keys of that box are in [Send, hold and attach](WEB-CHAT-SENDING.md).

Web and desktop: while the message box is empty, `shift+↑` / `shift+↓` raise or lower the reasoning effort shown beside it, in chats, bot chats and New session. It stops at the engine's first and last level. With text in the box the arrows select it as usual. A running turn finishes first. Change the keys in **Settings → Keys**.

## Hold ctrl to reveal follow-up keys

Hold Ctrl (Command on macOS Desktop) for 400 ms to display available direct shortcuts for the current focus. Release or press any key to close it. Requires a terminal supporting the kitty keyboard protocol ([Troubleshooting](./TROUBLESHOOTING-TERMINAL.md#holding-ctrl-does-not-open-the-direct-shortcut-guide)).

## Dictate with one key (web)

When dictation is set up (Settings → Voice), a focused session pane in the browser takes speech from the **right** `cmd` on macOS (the right `alt`, the key right of the space bar, elsewhere); the left one keeps its shortcuts. On the New session page the words go into the prompt instead of being sent, and the key's hint and pill sit in the prompt box. Hold it, talk, and let go to send. Or double-tap it to start, talk as long as you like, and tap it once to send; `esc` drops the take. A pill at the bottom center of the window shows the live waveform; after a double-tap its ✓ and ✕ send and drop. Pressing any other key while the modifier is down is an ordinary shortcut and records nothing. **Settings → Voice → Dictation key** records another key for that browser (any key, e.g. F13 or CapsLock); a chord with another modifier still records nothing.

## One-press keys

| Key | Action |
|---|---|
| `F1` | Open live keymap (any pane) |
| `ctrl+q` | Focus sidebar; press again there to quit immediately |
| `ctrl+t` | Open New session page |
| `ctrl+w` | Close active split, or active tab if unsplit |
| `enter` | Reopen session when all tabs are closed; unarchive the archived session on screen |
| `ctrl+[` / `ctrl+]` | Previous / next tab (`ctrl+[` needs kitty protocol) |
| `ctrl+1` … `ctrl+9` | Jump to tab N (needs kitty protocol) |
| `ctrl+\` | Split right (needs kitty protocol) |
| `ctrl+=` | Split down (needs kitty protocol) |
| `F2` | Rename active split, or tab if unsplit |
| `F3` | Focus next split |
| `F4` | Cycle focus forward |
| `F5` | Confirm and reset active terminal; on another machine's session, reconnect without ending anything |
| `F7` | Jump to next active Inbox item |
| `s` in Inbox | Move to Later or restore |

In a browser where `ctrl+w` closes the browser tab, use `ctrl+a` `w` instead. `ctrl+n` stays unbound so embedded terminals keep readline history navigation. Run `rove doctor` if kitty-protocol chords (`ctrl+[`, `ctrl+\`, `ctrl+=`, `ctrl+1`–`9`) do not respond.

In rove-web on a computer, `ctrl+1` … `ctrl+9`, `ctrl+[` and `ctrl+]` also work while you write: in the message box of a session or a bot, a web page's address field and the code editor. What you typed stays, and coming back to a chat puts the cursor where it was. On Linux and Windows, `ctrl+[` and `ctrl+]` in the code editor change the indent instead, and a number with no tab is left to the browser. Keys pressed while an input method is choosing words are left to it.

In the code editor of rove-web, `ctrl+shift+[` and `ctrl+shift+]` fold and unfold the block at the cursor (`cmd+option+[` and `]` on macOS), `ctrl+alt+[` and `]` fold and unfold all, and `ctrl+d` (`cmd+d`) also selects the next place with the same text.

## Horizontal keys: `h` / `l`

Whenever no text field has focus, `h` and `l` mirror `←` and `→` in pickers, dialogs, schedule fields, Kanban cards, and the Files tree. In the sidebar, `l` opens the highlighted row and `right` focuses the engine pane.

## Mod menus

Enter opens the focused menu. ↑ and ↓ move through choices. Enter selects a choice or submits the custom field. Esc dismisses the menu and keeps the mod open.

## Project docs editor (web)

While you edit a [project document](WEB-DOCS.md), `ctrl+s` (`cmd+s` on macOS) saves at once, `ctrl+f` (`cmd+f`) opens find and replace, `esc` closes it, and `tab` and `shift+tab` indent. To leave the editor with the keyboard, press `esc` and then `tab`.

In formatted editing, `/` at the start of a line or after a space opens the insert menu: `↑` and `↓` move, `enter` or `tab` inserts, `esc` closes it. These work on the text you are in (use `cmd` for `ctrl` on macOS):

| Key | What it does |
|---|---|
| `ctrl+b` / `ctrl+i` / `ctrl+shift+s` / `ctrl+e` | Bold / italic / strikethrough / inline code |
| `ctrl+alt+1` … `ctrl+alt+6`, `ctrl+alt+0` | Heading 1 to 6, plain text |
| `ctrl+shift+8` / `ctrl+shift+7` / `ctrl+shift+b` / `ctrl+alt+c` | Bulleted list / numbered list / quote / code block |
| `ctrl+z` / `ctrl+shift+z` | Undo / redo |
| `tab` / `shift+tab` | Indent or outdent a list item, or move between table cells |
| `enter` in a table | The cell below, adding a row at the end |
| `ctrl+enter` | Leave a code block |
| `ctrl`+click on a link | Open it |

## Web tab lists, pickers and controls

In rove-web, a row of tabs (Connectors, Sessions, Bots, Mods…) is one `tab` stop: `←` and `→` move to the previous or next tab and show it, wrapping at the ends, and `home` and `end` jump to the first and last. In a picker (engine, model, folder, branch), typing a letter jumps to the next choice that starts with it, `↑` and `↓` wrap from the last choice to the first, `home`, `end`, `pgup` and `pgdn` move further, and `space` picks like `enter`. Where you can pick several, each key press picks or clears one choice: `shift` with an arrow and `ctrl+a` (`cmd+a` on macOS) do nothing, so one press never runs more than one action. In a picker with a search field, the arrows move through the rows while typing stays in the field. The digit keys, `enter`, `esc` and `←` back out of a sub-list keep working as before.

A segmented control (a short row of choices, one picked) is one `tab` stop too, and `←`/`→` move the pick. In a number field, `↑` and `↓` step by one step, `pgup` and `pgdn` by ten, `home` and `end` jump to the lowest and highest value, and holding a step button keeps stepping. In a toolbar search field (Sessions, Bots, Settings), `esc` empties a filled field and leaves the cursor in it; on an empty field it does what it did before.

In a chat with a question card open, `esc` answers nothing: it takes the focus off the card or the empty message box, and the turn goes on. Skip a question with its ×; stop the turn with the stop button. With no question open, `esc` in an empty message box stops the running turn, also at a permission card.

The grip on the edge of the session list is a `tab` stop: `←` and `→` move it 16px, `shift+←`/`shift+→` 64px, and `esc` while dragging puts it back where the drag started. In rove-web on a computer, the line between two [blocks](WEB-BLOCKS.md) of a session is a `tab` stop too: `←` and `→` move an upright line 16px, `↑` and `↓` a flat one, and `shift` makes it 64px. `ctrl+[` / `ctrl+]`, `ctrl+1`–`9` and `ctrl+a` `w` act on the tabs of the block that has the keyboard. In the command palette, `↑` and `↓` wrap from the last row to the first. In a menu, typing jumps to the next item that starts with what you typed, ignoring case and accents. `esc` closes only the topmost layer (a menu over a dialog closes the menu first), and focus goes back to what opened it.

## In this section

- [Keys by pane](KEYBINDINGS-PANES.md)
- [Rove Desktop on macOS](KEYBINDINGS-DESKTOP.md)
- [Customize keys](KEYBINDINGS-CUSTOM.md)

## iOS reply field

Return commits an active input method candidate, then the next Return sends. On a hardware keyboard, Shift+Return inserts a line break in the native composer.
