# Several conversations with one bot

Open a second chat with the same bot when a topic is long or unrelated to the first. Both run at the same time.

![A new conversation with Alfred: same personality and memory as the main chat, with its own context, and a switch to bring the main points of the main chat](assets/automation/bots-conversations.png)

Click **New conversation** at the top of the bot's chat (on a phone that also has spaces for chats, under **⋯**), or in its row menu, and send a message. The conversation lists under the bot with its own title and unread mark. Nothing is created until you send.

Turn on **Bring the main points of the main chat** to hand them over with your first message.

From a shell:

```bash
rove api bot-chat --id scout --title "Release plan" --prompt "Let's plan the next release here."
```

Add `--bring` for the main points, or `--engine`, `--model` and `--effort` to run it on something else.

## What they share

| Shared | Separate | Main chat only |
|---|---|---|
| `SOUL.md` and `MEMORY.md` | Messages and context | Check-ins |
| Face and name | Title, status, unread mark | Reminders of unfinished things |
| Connectors | Engine and model, if you change them | Messages from connectors and routines |

When memory or personality changes in one conversation, the others learn it with their next message. A small **Memory updated** line under that message shows what changed.

Rename, pin, archive or remove a conversation from its own row. A bot also opens one itself when a topic should go on beside the chat.

## See also

- [The Bot panel](BOTS-PANEL.md)
- [Bots](BOTS.md)
