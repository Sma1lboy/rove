# Send, hold and attach

You can write to an agent while it works. The key you press decides whether your message joins the current turn, waits for the next one, or stops it.

![What each key does while the agent answers: Enter puts the message into the running turn, Command Enter holds it for the next turn, Option Enter stops the turn and sends now](assets/clients/chat-sending.svg)

| Press | While the agent answers |
|---|---|
| `Enter` | Goes in now, without stopping the turn |
| `⌘ Enter` or `Ctrl Enter` | Held until the turn ends |
| `⌥ Enter` or `Alt Enter` | Stops the turn, then sends |

With nothing running, all three send. `Shift Enter` starts a new line.

## Messages to a working bot

The bot reads your message at its next step. The command it is running keeps going, and it finishes the reply it is writing first.

- **Claude** reads it when the current command ends. Until then the message waits above the box, where you can still edit or remove it.
- **Codex** takes it at once, so it goes straight into the chat. While Codex is writing a reply, the message waits above the box until that reply is done.
- **Antigravity** takes it at once too, and reads it when the current command ends. This needs Antigravity CLI 1.5.0 or later. With an older one, the row says **After this turn**.

Slash commands such as `/compact` always wait for the turn to end. A question the bot asks after you wrote your message moves to the Inbox, so your message doesn't wait behind it.

If you press Stop while a message is waiting, the bot stops and then answers that message.

## Held messages

They wait above the box, where you can edit or remove them. Messages that other sessions queued for this one are listed there too.

**Check if it arrived** marks a message Rove was cut off while sending. Look in the session, then remove it.

## Attach files

Click the paperclip, or paste a picture. The file stays in the box while it uploads, with its progress. Your message waits for the upload; remove the file to send without it.

- **The connection drops:** the upload goes on where it stopped.
- **It fails:** the row gives the reason, with **Retry** and **Remove**.
- **You reload the page:** the upload goes on if the browser kept the file. If not, the box asks you to pick it again.

## A message without an answer

If the page closed before the agent answered, the message waits above the box the next time you open Rove, with **Send again**, **Edit** and **Remove**. Rove never sends it again by itself. After 10 minutes, sending again can deliver it twice; the row says so.

If you press Stop before the agent began to answer, your message goes back into the box with its files.

## See also

- [Chat view](WEB-CHAT.md)
- [Dictation](WEB-DICTATION.md): talk instead of typing
