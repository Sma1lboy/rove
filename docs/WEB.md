# Web client

`rove --web` opens Rove in a browser, with the same sessions and terminal tabs as the TUI. The [iOS](IOS.md) and [Android](ANDROID.md) apps connect through it too.

Each browser tab keeps its own session through a reload. A new one opens on the session you used last.

![Rove web client showing the session rail on the left and a live session terminal running git status and bun test](assets/clients/web-workspace.png)

```bash
rove --web                 # this computer only, port 7878
rove --web --port 7900     # another port
```

It prints two links and runs until you stop it:

```text
open: http://127.0.0.1:7878/
pair: ws://127.0.0.1:7878/?token=…
```

Open the first link on this computer. No token is needed. The second link pairs a phone.

## Find your way around

| Where | What it does |
|---|---|
| Sidebar | Your workspaces, sessions and bots ([Sidebar](WEB-SIDEBAR.md)) |
| **New session** | Pick a folder and an engine, then type ([Start a session](WEB-NEW-SESSION.md)) |
| **Chat** tab | Read the session as a conversation ([Chat view](WEB-CHAT.md)) |
| Blocks | Split a session to see several tabs at once ([Session blocks](WEB-BLOCKS.md)) |
| **Files** | Browse, find and search files ([Find and open files](WEB-FILES.md)) |
| **Chat** message buttons | Take work back or try another way ([Go back](WORKTREES-REWIND.md), [Fork](WORKTREES-FORK-MESSAGE.md)) |
| **Diff** | Review changes ([Diff review](REVIEW.md)) |
| **Files** → **Project docs** | Write documents every session of a workspace shares ([Project docs](WEB-DOCS.md)) |
| **Browser** | Open your dev server beside the agent ([Side-panel browser](BROWSER.md)) |
| **Context** | See what fills the engine's context window |
| **Inbox** | Sessions that need you ([Inbox](TUI-INBOX.md)) |
| Quota bar | Usage left, and what you spent ([Quota](ENGINES-QUOTA.md)) |

`ctrl+a` `/` opens the command palette, or `cmd+k` in Rove Desktop on macOS. It runs commands, jumps to sessions and [searches conversations](WEB-SEARCH.md). `ctrl+a` `,` opens Settings.

## Keyboard

The web client uses the TUI's keys and your own `~/.rove/settings/keybindings.yaml`. The browser keeps a few for itself, so close a tab with `ctrl+a` `w` and open one with **+**. See [Keybindings](KEYBINDINGS.md).

## Limits

- The standalone `rove` binary has no web client. Install the npm package to use `rove --web`.
- An open browser tab resizes the shared terminal, so a TUI on the same session redraws at that width.
- Over the relay, the terminal always uses xterm.js, so sixel and iTerm images do not show.
- Over the relay, interactive widgets and live HTML previews need a relay that serves the current files. An older relay shows a note or the still page instead, and an older phone app shows a note for PDF previews.

## In this section

- [Sidebar](WEB-SIDEBAR.md)
- [Start a session](WEB-NEW-SESSION.md)
- [Chat view](WEB-CHAT.md)
- [Session blocks](WEB-BLOCKS.md)
- [Search sessions and conversations](WEB-SEARCH.md)
- [Find and open files](WEB-FILES.md)
- [Project docs](WEB-DOCS.md)
- [Dictation](WEB-DICTATION.md)
- [Use it on a phone](WEB-PHONE-LAYOUT.md)
- [Home screen and notifications](WEB-PHONE.md)
- [Sign-in and remote access](WEB-SECURITY.md)
- [Embed Rove in another page](WEB-EMBED.md)
