# Search sessions and conversations

Find a session by its title, branch or pull request, or by anything that was said in it.

![The command palette with "refund webhook" typed: two matching sessions, then two messages from conversations with the words marked](assets/clients/web-search.png)

Press `ctrl+a` `/` (`cmd+k` in Rove Desktop on macOS) and type. In the terminal, `ctrl+a` `/` searches the same things and `enter` opens the session.

- Words can come in any order. Exact phrases are listed first.
- `420`, `#420` or a pasted pull request link finds the session with that pull request.
- Pick a result to open the chat at the matching message.

## Search one workspace

Click a workspace name in the sidebar to open its **Sessions** page and use the box there. Active and archived sessions are listed together, and below them what was said.

## What is searched

| Searched | Notes |
|---|---|
| Archived sessions | Open to read; **Unarchive** brings one back |
| Closed tabs and text from before `/clear` | Opens as an earlier conversation |
| Your other computers | Results join within 3 seconds |
| Tool output | Not searched |

In an earlier conversation, **Back to the current one** or sending a message returns you to the live chat. Sending a message in an archived session also unarchives it.

One line under the results names what was not searched: a computer that did not answer or runs too old a Rove, or a session whose engine's history Rove cannot read.

## See also

- [Sidebar](WEB-SIDEBAR.md)
- [Search text in files](WEB-FILES-SEARCH.md)
