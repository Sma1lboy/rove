# Board and hand-off

Each [group chat](BOTS-GROUPS.md) has one board for todos, decisions, points and links. From a message or a board item, **Hand off** makes a Kanban card or sends the text to a session.

![A bot's reply suggests three tasks; you click Add 3 to the board and they become board items; you click Hand off on one and it becomes card #12 in a workspace's Kanban backlog, with the item marked Handed to](assets/automation/bots-group-board.svg)

**Handing off to a session starts that session working at once.** A Kanban card starts nothing. Bots cannot hand anything off, and text pasted into the group never starts work by itself.

## Put something on the board

- Hover a message and click **Add to board**.
- Open **Group info → Board** and click **+**.
- Tell a bot: "记到白板上", "add a todo", "note it down". It writes at once.

When you ask a bot for tasks or a plan, its list shows under the reply as a suggestion with a tick box per line. Nothing is on the board yet. Click **Add N to the board** for the ticked lines, or **Not now**.

Saying yes in your next message ("可以", "加上吧", "go ahead") does the same as the button, as long as that suggestion is the only one open. "好的", "收到" and "ok" are not a yes.

On the board, tick todos off, remove items, or click one to jump to the message it came from. Finished todos fold under **Done · N**. A board holds 100 items; lines that did not fit stay on the suggestion until you make room.

## Hand off a message or an item

1. Click **Hand off…** on a message or an open board item.
2. Pick **Kanban card** and a workspace, or **A session**.
3. Read the text in the dialog, then confirm.

The dialog shows everything that will be sent, word for word: the message or item, and one line saying which group it came from and who said it. The rest of the conversation never goes.

| Target | What happens |
| --- | --- |
| **Kanban card** | One card in that workspace's backlog. Needs the Kanban mod. |
| **A session** | The text arrives as a message from you. |

Handing the same thing to the same place again creates nothing and tells you where it already went.

## Follow up

The message or item now shows **Handed to …**. Click it for a small card:

- **Sent to** is the one target: the workspace and card number, or the session's name and branch.
- **Right now** is the card's column, or whether the session is working, waiting on you or quiet.
- **Open the card** and **Open the session** go there. A notice offers **Back to** the group for twenty seconds.

Delivered is not done. The state is read when you click, and nothing the session wrote is copied into the group.

## See also

- [Who replies in a group](BOTS-GROUPS-REPLIES.md)
- [Work tracking](WORK-TRACKING.md): the Kanban board a card lands on
