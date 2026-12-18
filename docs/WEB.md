# Web client

`rove --web` runs Rove in a browser over the same daemon, sessions, and terminal tabs as the TUI. It also runs the bridge for the [iOS](IOS.md) and [Android](ANDROID.md) apps.

![Rove web client showing the session rail on the left and a live session terminal running git status and bun test](assets/clients/web-workspace.png)

```bash
rove --web                 # listen on 127.0.0.1:7878 only
rove --web --port 7900     # use another port
```

It prints two links and stays running until you stop it:

```text
open: http://127.0.0.1:7878/
pair: ws://127.0.0.1:7878/?token=…
```

Open the first link on this computer (no token needed; see [Sign-in modes](WEB-SECURITY.md#sign-in-modes)). The second link pairs a phone.

## Sessions and workspaces

If a new worktree takes a moment to prepare, the session area shows its title and progress. The terminal then tells you when repository setup is holding up the agent.

- **Session rail.** Lists workspaces, sessions, and tabs with status marks (`?` waiting on you, `!` needs you, `●` unseen turn, `○` quiet, spinner while working) and PR badges. On a phone, the branch line also shows how many commits it is behind (`↓N`). Offline remote machines grey out with a hover reason.
- **Group, sort, and drag.** Set global grouping (**By workspace**, **By state**, **Latest activity**) in **Settings → Appearance → Session list**, and sort by **Latest activity**, **Newest first**, **Needs you first**, **Name**, or **Manual**. Each workspace header has its own **Group and sort** override. In **Manual** sort, drag workspaces or sessions to reorder them across all clients. In any other sort the rows do not drag, and a drag never changes the sort.
- **Group sessions.** ⌘/Ctrl-click or Shift-click several top-level sessions of one workspace, right-click, pick **Group N sessions**, type a name and press Enter. They move under one row with that name, the same row a parallel round gets, and keep their own titles; child sessions cannot be grouped. **Remove from group** on a session's menu (or on several picked sessions) takes it back out; a group of one disappears. Right-click the group's name and pick **Ungroup** to take every session out at once.
- **Session archive.** Select a workspace name to open **Sessions**. Search **Active** or **Archived** by name or branch. Under **Active**, choose **Select**, check the sessions, then choose **Archive N sessions**. Search keeps your selection. Review merged PRs and uncommitted changes before confirming. In the sidebar, ⌘/Ctrl-click or Shift-click sessions and choose **Archive N sessions** to archive them at once, like each row's own **Archive**; if any are still working, one confirm lists them. Select all children before archiving a parent. The batch skips live terminals and keeps files and branches. Under **Archived**, search by name, workspace or branch and choose **Unarchive** to restore a session and its archived children. For all workspaces, search for **Session archive** in the command palette or open it from **More** on a phone.
- **Menus.** Right-click a workspace, session, or tab (long-press on a phone) for **New session** (child session in that directory), close tab, rename, rename branch, pin, set status, change engine, copy ID/branch/path, land, and delete. **More → Share with a guest** makes a link that lets someone without Rove watch that one session ([Sharing](SHARING.md#guest-links)). **Continue in another engine…** opens the new session page in handoff mode. Review the draft (up to 8,000 characters of recent output plus the last request when available), choose an engine and optional model, and select **Send**. The new session shares the workspace. For an exited engine the handoff replaces that tab. Cancel leaves the source unchanged. Open menus take letter shortcuts.
- **Bots.** Open **Bots** to search by name, engine or model. Select a bot to open its conversation. Its menu lets you rename it, change its look or hide it. Use **Hidden → Restore** to bring it back. The group arrow folds the list and **+** adds a bot.
- **New session.** Click `+ New session` at the bottom of the rail (or open Rove on desktop with no session selected). Pick a workspace and an engine, then send the first message. Use **Worktree** beside the workspace to switch between an isolated branch and the current checkout. Expand **Advanced** for machine, model and scheduling options. Paste or drop images and PDFs, or paste URLs for titled link badges that expand when sent. `/?prompt=hello&repo=/path/to/repo` prefills the composer without starting anything.
- **Session actions.** In a session menu, **Fork into a new worktree** starts from a chosen branch with one to five attempts. **Run again** repeats the original brief unchanged. **More → Retry with edited prompt…** lets you edit it. Each opens the new session page with the source and destination above the composer. Switching sessions, returning to the list, or losing the connection puts the action aside. Use **Resume handoff** or the corresponding action above **New session** in the sidebar to return with your edits. Back and Forward skip these views. Action drafts live only in this tab’s memory until you cancel, send successfully, or reload. Leaving does not stop work already sent. A regular new session keeps its own draft.
- **Failed starts.** The composer keeps your message, uploaded attachments and settings. Correct the problem and press **Retry**. If the session already exists, retrying the same setup reuses it. If the connection dropped during creation, check Sessions before starting again.
- **Workspaces and folders.** Click the workspace chip to pick a saved workspace, Shift-click (or ⌘/Ctrl-click) to add more repos for a multi-repo session, or paste a GitHub URL or `owner/repo` to clone into `~/.rove/repos/` on Start. Plain folders open in place with worktrees off. Click **+ Open folder…** to browse local folders (`→`/`Tab` enter, `←` up, Enter pick).
- **Compare engines.** Toggle **Compare engines** in the engine chip to fan one prompt out to multiple engines in parallel worktrees. Open **Compare** from the rail row to inspect replies and diffs side by side, then click **Keep this one** to mark the winner and optionally archive the rest.

## Chat, side panel, and tools

In a local Codex terminal started from the web client, select **Generated image** to open the preview. Press Esc to close it. Sessions started before the update need a fresh Codex process to detect image support.

On a phone, a bar at the bottom has **Sessions** (the list), **Bots**, **+** (the new session page), **Inbox** and **More** (Kanban, Routines, Connectors, Issues, each open mod pane, Mods, Session archive, Settings). More shows how many routines need you, and so does its Routines row. A new session you are writing stays as it was, folder and engine included, while you look at another tab; + brings it back. In a session's chat the terminal keys replace the bar only while the engine waits on its own menu, and the bar returns once you answer. The bar hides while the keyboard is up.

On a phone, Return confirms an active input method candidate. Once the text is committed, one Return sends the message. Shift+Enter still inserts a line break.

On a phone, **Settings → General → Hide the engine's input box** (off by default, kept per browser) slides the input box that Claude Code, Antigravity and Codex draw at the foot of the terminal under Rove's message box, so only the conversation shows. It comes back while the engine shows a menu or its own box holds text.

- **Chat view.** Click **Chat** in the top bar to switch between the terminal and the conversation (enable **Settings → Appearance → Chat as a side column** to view both side by side). Shows Markdown turns, collapsible tool calls, inline image thumbnails, and live Claude Code turns with clickable choice cards. Where the engine compacted the conversation, a "Context compacted" divider marks the spot, with the token count when the engine records one.
- **The Chat message box.** Under the text field: attach a file, the engine's permission mode (in a bot's chat, click for a menu of the modes its engine has, with a line on each; a mode this session cannot switch to is greyed out with the reason, and a switch the engine refuses is reported and the chip goes back to the real mode; in a terminal session a click steps to the next mode), the engine and model (click to change it), a ring that fills with the share of the context in use (click for the breakdown), the microphone, and Send. While the engine is working and the field is empty, Send becomes Stop. Stop puts a message the engine had not started answering back in the field. `⌘ Enter` (`Ctrl Enter` elsewhere) holds a message until the running turn ends; held messages are listed above the field, each with edit and remove. `Shift Enter` in a Markdown list starts the next item (numbered, with a fresh `[ ]`), and on an empty item ends the list; `Enter` inside an open ``` code block adds a line instead of sending. Type `/` first for the engine's commands, or `@` for a file or another session. Each message has a quote button that starts your reply with it, and a **Latest** button appears once you scroll up. A question a session raised for you (`rove api gate-raise`) shows as a card above the field with its choices. So does a question or permission card in a bot's chat that you leave unanswered and send a message instead: the agent takes your message first, and whatever you pick later reaches it as a new message. The questions left from one card stay together as one card, in the bot panel and as one Inbox row; above a bot's message box, every open question of that bot, from any card or none, shares one card. Either way it is one question at a time with numbered tabs `1…n` above it; picking a choice answers that question and moves to the next one still open, an answered tab shows `✓`, and opening it shows one line with what you answered (“Answered: …”) instead of the choices; a question the agent withdraws or replaces leaves the card at once, and the card folds once only answered ones are left. A permission card handled this way did not run the call; after you allow it, the agent runs it again and asks once more.
- **Side panel.** Use the top-right **Files**, **Diff**, **Browser**, and **Context** buttons (or the phone view switcher):
  - **Changes in other sessions.** Diff checks the same path across separate worktrees of the same repository. Select a match to open that session’s file. The overview includes committed and local changes across the session even when the diff below shows one scope. “Both” means a committed file also has local edits. Only Git’s unmerged status earns a conflict label. This read-only check cannot predict a merge. It reads up to four sessions in sequence per page and shows the first twelve matches plus a remaining count. Use Next for more sessions or open one file to narrow the search. Refresh after a change or when the one-minute snapshot expires.
  - **Files & Diff:** browse files, review diffs, leave line notes, watch PR checks, and run Auto-fix CI ([Diff review and PR checks](REVIEW.md)).
  - **Browser & previews:** open detected dev servers (proxied over tunnels and the relay), mark up screenshots, and preview Markdown, HTML, SVG, images, and PDFs ([Side-panel browser and previews](BROWSER.md)).
  - **Context:** inspect the active engine tab's context window by category; hovering a row highlights its bar segment.
- **Command palette & Inbox.** Press `ctrl+a` `/` (`cmd+k` on macOS Desktop) to run commands, jump to sessions, or search conversation text (2+ characters). Click `INBOX n` at the top of the rail to triage sessions needing attention in the [shared Inbox](TUI-INBOX.md). Use `↑`/`↓` to move, Enter to open for review, `d` to mark handled and `s` (PROPOSED) to move to Later or restore. On a phone swipe left to handle, right to defer or restore. Opening leaves the item pending.
- **Mods.** Active mods appear as their own rows in the rail. Click **Mods** below them for two tabs. **Market** shows GitHub Flow and Kanban with a worked example, then every mod Rove can list, and installs any other one from GitHub (`owner/repo`). **Installed** updates, turns off or removes what you have. **Installing from GitHub runs the mod's build commands without listing them first**; the install dialog links to the mod's manifest, and `rove mod install` or TUI **Settings → Marketplace** lists them ([Mod authoring](MOD-PROCESS.md)).
- **Connectors.** Click **Connectors** in the rail. What is connected comes first, then what to try next; pick a row to set up GitHub, other devices, Lark, WeChat, E2B, machines, Webhooks or the local MCP server.
- **Settings.** Press `ctrl+a` `,` and use the top search box to filter every section: **General** (language, default shell, custom worktree folder), **Appearance** (themes, session list, status icons/shape, new session wave, monospace and UI fonts/sizes), **Notifications** (toasts, chime, Web Push), **Keys**, **Engines** (drag to order, custom icons), **Mods**, **Voice**, and **Auto routing**.

## Keyboard

The web client shares the TUI keymap and `~/.rove/settings/keybindings.yaml` (`j`/`k`, Enter, `n`, `/`, `r`, `d`, `ctrl+a` sequences, `F1`, `ctrl+1`…`9`, `F2`–`F5`, `F7`).

Shortcuts the browser reserves never reach the page: close a tab with `ctrl+a` `w`, open one with `+`, and close the tab normally to quit. See [Keybindings](KEYBINDINGS.md) and [web parity](web/PARITY.md).

## Limits

- The standalone `rove` binary does not include the web client; install the npm package to use `rove --web`.
- An open browser tab resizes the shared terminal to its own width, so an attached TUI may redraw at that width.
- Over the relay, a single message is capped near 700 KB (large image pastes fail) and notification chimes do not play.
- **New session from this branch** is unavailable for LayerFS sandboxed sessions.
- The terminal shows Kitty graphics (sent inline, not as file paths), sixel and iTerm inline images. Over the relay the terminal is xterm.js, which shows only Kitty images that are placed by ID or with Unicode placeholders. Pictures in the last 8 MB of output come back when you switch sessions or reload.

## In this section

- [Dictation](WEB-DICTATION.md)
- [Sign-in and remote access](WEB-SECURITY.md)
- [Home screen and notifications](WEB-PHONE.md)
