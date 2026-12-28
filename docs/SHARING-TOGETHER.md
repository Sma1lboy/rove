# Work together in one session

Invite people you trust into a live session. They write to the agent themselves, and every message carries their name.

![Share this session, with Work together picked: a warning that participants can make the agent run commands, a name field with Dana, and Kai already in](assets/clients/sharing-together.png)

**A participant's message can make the agent run commands on your computer.** Rove starts engines with [permission prompts off](ENGINES-PERMISSIONS.md) unless you changed that, so one message is enough. The chat is not a sandbox.

1. Keep `rove --web` running on your computer.
2. Press the share button on the session and pick **Work together**.
3. Read the warning, enter their name and press **Copy link for …**.
4. Send the link. Rove shows it only once. **Invite someone else** makes the next one, up to 8 people.

## Who can do what

| | You | Participant | [Watch link](SHARING-WATCH.md) |
|---|---|---|---|
| Read the conversation | Yes | Yes | Yes |
| Message the agent | Yes | Yes | Through your Inbox |
| Edit a waiting message | Yes | Their own | No |
| Approve a permission prompt | Yes | No | No |
| Terminal, files, other sessions | Yes | No | No |

While the session waits for your approval, participants' messages wait too. A participant sees why a message has not gone in yet, and that it is kept.

If Rove cannot tell the engine's approval menus from its message box, the session offers only **Watch**.

## Remove someone

Press **Remove** beside their name under **Who can get in**. They are disconnected at once and their waiting messages are dropped. **Stop all sharing** ends every link.

The TUI has no share button yet.

## See also

- [Sharing](SHARING.md)
- [Through an encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay): how the links travel
