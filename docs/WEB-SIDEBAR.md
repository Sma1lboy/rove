# Sidebar

The sidebar lists every session under its workspace, with a mark that says whether it is working, finished or waiting for you.

![Rove web sidebar with the right-click menu open on a session: new session, continue in another engine, fork, rename, pin, land, archive and remove](assets/clients/web-sidebar-menu.png)

Right-click a session for its menu, or long-press on a phone. Letters on the right of the menu are shortcuts.

## Group and sort

Hover a workspace name and click **Group and sort**. The choice applies to that workspace. To group the whole list by workspace, state or latest activity, use **Settings → Appearance → Session list**.

| Setting | Choices |
|---|---|
| Group by | None, By state |
| Sort by | Manual, Newest first, Latest activity, Needs you first, Name |

Rows drag only in **Manual** sort. The new order shows in every client.

A collapsed group still lists its sessions that are not idle. Turn that off with **Collapsed groups show active sessions** in the same settings.

## Work on several sessions at once

⌘-click or Shift-click sessions (Ctrl-click on Windows and Linux), then right-click:

- **Group N sessions** puts them under one name. They must be top-level sessions of one workspace.
- **Archive N sessions** hides them all. If some are still working, Rove asks once and lists them.

To undo a group, right-click its name and choose **Ungroup**.

## Archive and restore

Archiving hides a session and ends its terminals. Its files, branch and conversation stay.

Click a workspace name to open its **Sessions** page. **Active** has a **Select** button for archiving many at once; it skips sessions with a live terminal. **Archived** has a search box and **Unarchive**, which also brings back the session's children. For all workspaces, open **Session archive** from the command palette. Sending a message in an archived session unarchives it, reopens its agent and delivers the message.

## Change the marks

**Settings → Appearance → Session status** shows the engine's icon, the status dots, or both. **Status shape** swaps the dots for a dotted moon.

## See also

- [Start a session](WEB-NEW-SESSION.md)
- [Worktrees](WORKTREES.md): what land and remove do to your files
- [Sharing](SHARING.md#guest-links): let someone watch one session
