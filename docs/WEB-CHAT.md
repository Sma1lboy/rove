# Chat view

Click **Chat** at the top of a session to read it as a conversation instead of a terminal. Bots always open this way.

![The Chat message box with a question card above it: PR 236 is green, merge it now, with Merge, Wait for review and Close it buttons](assets/clients/web-chat-box.png)

To keep the terminal and the chat side by side, turn on **Settings → Appearance → Chat as a side column**.

## The message box

| Control | What it does |
|---|---|
| Paperclip | Attach a file |
| Mode | How much the engine may do without asking |
| Engine icon | Change the engine, model or [reasoning effort](ENGINES-PICKING.md#change-a-running-session) |
| Ring | How full the context window is. Click to see [what fills it](#what-fills-the-context) |
| Arrow | Send. Shows Stop while the engine works |

Attached files stay in the box while they upload, with progress on the thumbnail and in the row. If the connection drops, the row says it is waiting for the network and the upload picks up where it stopped; the finished file is checked against its SHA-256 and retried once if the bytes changed on the way. Other failures retry briefly and then stay in the box as a plain name + reason row with **Retry** and **Remove** (type and size failures only offer **Remove**), so you do not have to pick the file again. Sending waits for any file still uploading; removing it first lets the message go without it. Refreshing the page keeps the upload when the browser can hold the file; otherwise the box says the file has to be picked again. Signing out or losing device access deletes the cached upload bytes. Large phone photos are sent as they are, without resizing.

| Type | To |
|---|---|
| `Enter` | Send. While the engine works, the message goes in without stopping it; a bot takes it when its turn ends |
| `Shift Enter` | Start a new line |
| `⌘ Enter` or `Ctrl Enter` | Hold the message until this turn ends |
| `⌥ Enter` or `Alt Enter` | Stop this turn and send the message now. With nothing running, it is a plain send |
| `/` first | Pick one of the engine's commands |
| `@` | Mention a file or another session. In a bot's chat, also a bot or a bot conversation |

In a bot's chat, a picked bot or session becomes a badge with its live status, and the bot gets its exact id. **A mention only points the bot at it: nothing is sent to that session.** Archived sessions and sessions on a computer that is offline are not listed.

To reply to part of a message, select the words (hold them on a phone) and click **Quote** beside them. They go into the box as a quote, after anything you typed. `Esc` hides the button.

Held messages wait above the box, in Chat and in the terminal view, where you can edit or remove them. Messages other sessions queued for this one are listed there too. **Check if it arrived** marks a message Rove was cut off while sending: look in the session, then remove it. If you press Stop before the engine began answering, your message goes back into the box.

A message that comes back into the box brings its files as attachments, which you can open, remove or add to. A picture that is no longer on the computer says so.

If the page closes before a message gets an answer, the message waits above the box the next time you open Rove, with **Send again**, **Edit** and **Remove**. Rove never sends it again by itself. It checks the transcript first, so a message that did arrive is not shown. After 10 minutes a second send can arrive twice, and the row says so.

## Take work back

Point at a message you sent:

- **Go back to here** undoes the files and the conversation since then ([Go back to a message](WORKTREES-REWIND.md)).
- **Fork from here** tries another way in a new session ([Fork from a message](WORKTREES-FORK-MESSAGE.md)).

## What fills the context

Click the ring to see how much is fixed, meaning loaded before you type anything, and how much is messages. Below that are the biggest fixed items: rule files, MCP servers and skills.

Click an item to open its file. A Markdown file in the session's folder opens in Rove; anything else opens in the editor on the computer running Rove. **Full breakdown** opens the Context panel.

| Engine | Where the sizes come from |
|---|---|
| Claude Code | Claude Code's own count |
| Codex | Estimated from the session's log, marked with `~`. Only the total comes from Codex |
| Others | A total at most, no breakdown |

## Answer a question

A question from the agent shows as a card above the box. Click a choice, or type your own answer. Several questions share one card, with numbered tabs.

If you send a message without answering a bot, it reads your message first and the card stays. A command you allow that way did not run yet, so the bot runs it again and asks once more.

## Images

An image from the session's folder shows in place. An image from a website shows as a box naming the site, and loads only when you click it. Click any picture to page through all of them.

## See also

- [Dictation](WEB-DICTATION.md): talk instead of typing
- [Bots](BOTS.md)
