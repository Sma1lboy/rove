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

A collapsed group still lists the open session and the sessions that are not idle. A listed child session keeps its parent above it, so you can see whose it is. Turn that off with **Collapsed groups show active sessions** in the same settings.

## Work on several sessions at once

⌘-click or Shift-click sessions (Ctrl-click on Windows and Linux), then right-click:

- **Group N sessions** puts them under one name. They must be top-level sessions of one workspace.
- **Archive N sessions** hides them all. Rove first lists what goes, how many running sessions it stops, and which ones it skips because they are still busy.

To undo a group, right-click its name and choose **Ungroup**.

## Archive and restore

Archiving hides a session and ends its terminals. Its files, branch and conversation stay.

Click a workspace name to open its **Sessions** page.

- **Active** has a **Select** button for archiving many at once. Ticking a session ticks its children too.
- **N merged** ticks every session whose pull request is merged and has nothing newer in its worktree.
- Sessions that are working, waiting on you, holding a queued message or running a background command are skipped, with the reason next to them.
- **Undo** in the message that follows brings back exactly the sessions it took.
- **Archived** has **Unarchive**, which also brings back the session's children.

For all workspaces, open **Session archive** from the command palette.

## Find a session

Type in the sidebar filter to find one by title, branch or pull request number. To search what was said, archived sessions and your other computers, see [Search sessions and conversations](WEB-SEARCH.md).

## Change the marks

**Settings → Appearance → Session status** shows the engine's icon, the status dots, or both. **Status shape** swaps the dots for a dotted moon.

## See also

- [Start a session](WEB-NEW-SESSION.md)
- [Worktrees](WORKTREES.md): what land and remove do to your files
- [Sharing](SHARING.md#guest-links): let someone watch one session
