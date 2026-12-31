# Chat view

On a computer a session opens as a conversation, in its **Chat** tab. Its terminal is a tab of its own. On a phone, [a setting](WEB-PHONE-LAYOUT.md) picks which one opens.

![The Chat message box with a question card above it: PR 236 is green, merge it now, with Merge, Wait for review and Close it buttons](assets/clients/web-chat-box.png)

To keep the terminal and the chat side by side, right-click one of the two tabs and pick **Split right** ([Blocks](WEB.md#blocks)). If the terminal is not a tab yet, **+** opens it.

## The message box

| Control | What it does |
|---|---|
| Paperclip | Attach a file |
| Mode | How much the engine may do without asking |
| Engine icon | [Change the engine, model or effort](ENGINES-CHANGE.md) |
| Ring | How full the context window is |
| Arrow | Send. Shows Stop while the engine works |

Press `Enter` to send, also while the agent works. [Other keys](WEB-CHAT-SENDING.md) hold the message for the next turn, or stop this one.

Type `/` first to pick one of the engine's commands.

## Mention a file, a session or a bot

Type `@` to mention a file or another session. In a bot's chat, you can also pick a bot or one of its conversations. A picked session shows as a badge with its live status.

**A mention only points the agent at it: nothing is sent to that session.** Archived sessions and sessions on an offline computer are not listed.

## Quote part of a message

Select the words (hold them on a phone) and click **Quote** beside them. They go into the box after anything you typed.

## Take work back

Point at a message you sent:

- **Go back to here** undoes the files and the conversation since then ([Go back to a message](WORKTREES-REWIND.md)).
- **Fork from here** tries another way in a new session ([Fork from a message](WORKTREES-FORK-MESSAGE.md)).

## Answer a question

A question from the agent shows as a card above the box. Click a choice, or type your own answer. More in [Answer a bot's questions](BOTS-QUESTIONS.md).

## Formulas, diagrams and images

- **Formulas:** LaTeX between `$…$`, `$$…$$`, `\(…\)` or `\[…\]` is drawn as math. Copying one gives you the LaTeX. Prices such as "$5 to $10" stay text.
- **Diagrams:** a `mermaid` block is [drawn](BROWSER-PREVIEW.md). Press it to enlarge it.
- **Images** from the session's folder show in place. One from a website loads only when you click it.

## What fills the context

Click the ring to see what is loaded before you type anything, such as rule files, MCP servers and skills, and how much is messages. Click an item to open its file. **Full breakdown** opens the Context panel.

Claude Code reports its own count. For Codex, the parts are estimated and marked with `~`. Other engines show a total at most.

## See also

- [Send, hold and attach](WEB-CHAT-SENDING.md)
- [Dictation](WEB-DICTATION.md)
- [Bots](BOTS.md)
