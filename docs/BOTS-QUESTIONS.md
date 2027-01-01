# Answer a bot's questions

When a bot needs a decision, a card appears above its chat box and under **Needs you** in the [Bot panel](BOTS-PANEL.md). Pick an option, type your own answer, or close the card to skip it.

![A question card with five numbered tabs: PR 236 is green, merge it now, with Merge, Wait for review and Close it, and the message box below](assets/automation/bots-questions.png)

- **Several questions** share one card with numbered tabs. You can go back to any of them until the last one is answered.
- **Typing instead of picking** sends your message as the answer. The bot asks again only if your message did not answer it.
- **A new question while you type:** the first press sends nothing and says so. Press again to send your words to the question you see now.

**Approvals are different.** A command that needs your approval runs only when you choose. Typing a message never allows it.

## What stays in the chat

Each question leaves one line in the chat. Open it to see the questions and answers.

| The line says | What happened |
|---|---|
| **Your answer** and the option | You picked it |
| **answered in your own words, below** | You typed instead |
| **waiting for your answer** | It is open, above the chat box and under **Needs you** |
| **not answered at once** | The bot went on without your answer. What you chose later is its own line below |
| **skipped** | You closed the card |
| **ended without an answer** | The session stopped while it waited. Ask again |
| **not run, held for your decision** | You sent a message instead of approving |
| **denied** | You chose **Deny** |

## Messages you send while the bot works

They wait above the chat box, and you can edit, remove or send them now. Every device that has the chat open shows the same list. A draft you have not sent stays on the device you typed it on.

## When another session writes while a question is open

If you have the chat open and used Rove in the last 2 minutes, a message from another session waits until you answer, for at most 10 minutes. After that, or when you are not looking, it goes in at once and the question moves to **Needs you** in the Inbox. Your own messages never wait.

## See also

- [Chat view](WEB-CHAT.md)
- [Cards in the chat](BOTS-CARDS.md)
