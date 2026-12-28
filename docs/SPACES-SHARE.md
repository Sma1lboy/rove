# Share a space

Send a link and other people can look at your [space](SPACES.md), or use it with you. They open it in a browser and type a name. They need no account and no Rove.

![The Share this space dialog, with one link for people who can view and one for people who can operate](assets/clients/space-share.png)

**Anyone with the link gets in.** Send it only to people you mean to let in.

Press **Share** above the page, pick what they can do and press **Copy link**:

| Link | They can |
|---|---|
| **Watch** | See the page and everything in it |
| **Work together** | Also change the data and press the buttons |

A button they press waits in your Inbox until you agree, unless you [turned the question off](SPACES-BUTTONS.md) for it.

From a shell, with `rove --web` running:

```bash
rove api space-share --space local.release-board/board --role view
rove api space-unshare --space local.release-board/board --role view
```

## What they see

This space, and the title and state of the sessions it shows. Not your files, your terminals or your computer's name. They cannot change the page itself.

## Stop sharing

**Stop** beside a link under **Who can get in** ends it at once. There is one link of each kind, and making a new one ends the old one. A link nobody opens for 30 days ends by itself.

To remove what guests wrote, stop the **Work together** link, press **Versions** and then **Clear shared data**. What you wrote after sharing goes too, and earlier versions can then bring back only the page.

An agent that reads a space others could change is told that strangers may have written what is in it.

## What it needs

- Your computer on, with `rove --web` running.
- Through a relay that does not serve the current preview frame yet: on an iPhone, iOS 26; on a Mac, Safari 26 or another browser.
- A decent upload: guests load everything from your computer. A large page opened by several people takes minutes on a slow line.

## See also

- [Buttons that start work](SPACES-BUTTONS.md)
- [Sharing](SHARING.md): share a session or a page instead
