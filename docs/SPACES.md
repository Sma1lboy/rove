# Spaces

A space is a web page an agent makes for you inside Rove: a release board, a reading list, a form for the team. It gets its own row in the sidebar, or a place above your chats, and Rove keeps what you put in it.

![A release board opened from the sidebar: CI status and npm version on top, cards in To do, In progress and Released, and a Release button](assets/clients/space-board.png)

Ask any session or bot:

> Make me a release board.

It appears in the sidebar, already working. Then keep asking:

> Add a column.

> Show the newest version on npm.

The open page changes by itself, and waits while you are typing. What you put in it stays. If a new version does not load, you keep seeing the one before it.

## Make one from a shell

```bash
rove api space-create --title "Release board" --icon rocket \
  --sample release-board --npm my-package --github me/app
```

`--npm` and `--github` show the package's version and the newest CI run on `main` above the cards. `--github` uses your own `gh` login. Without `--sample` you get a short list to build on.

## Open it

| Where | How |
|---|---|
| Web and Rove Desktop | Click its row in the sidebar |
| Phone | Under **More**, full screen |
| Terminal | Every space has a row, which says how to open it in a browser |

## Keep it above a chat

A space can be in two places, in one of them or in both:

| Place | For | Where you find it |
|---|---|---|
| The sidebar | A page of its own, such as a release board | Its row, or **More** on a phone |
| Above a chat | Something to use while you talk, such as scratch paper | **⋯** in any session |

A new space is in the sidebar. Ask the agent to put it somewhere else.

Open a session, press **⋯** at the top right and choose **Show "…" above the chat**. Right-clicking the session in the sidebar has the same choice. From the space opened as a page, press **⋯** and **Show above a chat…**, then pick a session or type to find one. The space stays there while the messages scroll, so you can work in it and talk to the agent at once.

- The arrows open it as a page, with **Versions** and **Share**.
- Drag its lower edge to resize it. Click its name to fold it, and the **×** to take it away.
- Rove remembers this for each session, in this browser.
- **F4** goes from the space back to the message box.

On a phone, **⋯** at the top opens the space over the whole screen. The button is there once you have a space that can go above a chat. In a bot's chat the same menu holds **New conversation**.

A space can keep something different for each session, such as a sheet of scratch paper. That is up to the page: see [Write a space by hand](SPACES-WRITE.md).

## Take it out of the sidebar

Right-click its row, or press **⋯** on its page, and choose **Hide from sidebar**. Only the row goes: the space, its data and its links keep working, and one that can go above a chat is still offered there. Pages that other mods add can be hidden the same way.

To bring one back, open **Mods**, then **Installed**: hidden pages are listed there with **Show in sidebar**. This is for the web page, and it is the same in every browser you use with this computer. The terminal still lists everything.

## Go back

Press **Versions** above the page (on a phone, under **⋯**), then **Go back** on the one you want. Choose only the page, or the page and its data. Going back is itself a new version, so you can undo it.

From a shell:

```bash
rove api space-versions --space local.release-board/board
rove api space-restore --space local.release-board/board --version 4         # the page
rove api space-restore --space local.release-board/board --version 4 --data  # and its data
```

Rove keeps the last 20 versions, one a day for 30 days, and 30 days of data changes.

## Where it is kept

| What | Folder |
|---|---|
| The page | `~/.config/rove/mods/<name>/` |
| Your data | `~/.rove/mods/<mod>/spaces/<space>/` |

You can edit the page by hand: saving is enough. A space holds up to 5 MB, and one value up to 32 KB.

## See also

- [Buttons that start work](SPACES-BUTTONS.md)
- [Share a space](SPACES-SHARE.md)
- [Write a space by hand](SPACES-WRITE.md)
