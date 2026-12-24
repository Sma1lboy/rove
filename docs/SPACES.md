# Spaces

A space is a web page an agent makes for you inside Rove: a release board, a reading list, a form for the team. It has its own row in the sidebar, Rove keeps what you put in it, and the agent can change the page later without touching that.

## Make one

Ask any session or bot:

> Make me a release board.

It appears in the sidebar under its own name, already working. Then keep asking:

> Add a column.

> Show the newest version on npm.

A page that is open changes by itself. When you are typing, it waits until you stop. When a new version of the page does not load, the one before it stays on screen and a line says so.

Or make one yourself:

```bash
rove api space-create --title "Release board" --icon rocket \
  --sample release-board --npm my-package --github me/app
```

`--sample release-board` starts from cards in columns. `--npm` and `--github` put the package's version and the newest CI run on `main` above them; the second is read with your own `gh`. Leave `--sample` out for a short list to build on. The page is written in the language Rove is set to.

## Where it works

| | |
|---|---|
| Web and Rove Desktop | the row opens the page beside the sidebar |
| Phone | under **More**, full screen |
| Terminal | the row says how to open it in the browser; run `rove --web` first |

## Where things are kept

- The page is a folder, `~/.config/rove/mods/<name>/`. Edit it by hand if you like: saving is enough.
- What you put in it is on your computer, in `~/.rove/mods/<mod>/spaces/<space>/`, apart from the page. Changing or replacing the page never touches it.
- One value holds up to 32 KB and one space up to 5 MB.

## Go back

Rove keeps the last 20 versions of the page, one a day for 30 days, and 30 days of changes to the data.

```bash
rove api space-versions --space local.release-board/board
rove api space-restore --space local.release-board/board --version 4         # the page
rove api space-restore --space local.release-board/board --version 4 --data  # and what was in it then
```

Going back is itself a new version, so you can undo it.

## Buttons that start work

A page can have a button that sets a session to work. Ask for it:

> Add a release button that asks for the version.

What the button tells the agent is written in the space's `rove-mod.toml`, not in the page:

```toml
[[spaces.jobs]]
id = "release"
label = "Release"
repo = "/Users/me/app"   # the workspace it works in
session = "own"          # one session for this space; "new" starts another each time
prompt = """
Release version {version} of this repository. You are in a worktree of your own, not on main.
Start from the latest main: git fetch origin, then git switch -c release-{version} origin/main.
Follow RELEASING.md and stop if a check fails."""
params.version = { type = "text", pattern = "[0-9.]+", label = "Version" }
```

The session works in its own [worktree and branch](CONCEPTS.md#worktree-and-branch), not in your folder and not on `main`. It starts from the commit your folder is on and does not see changes you have not committed, so the prompt above says to fetch and start from the latest `main`. With `session = "own"`, the next press goes to the same session, in the same worktree and branch, as the last press left them.

Only checked values go into the prompt, in the places marked `{like this}`. A param is one of these, and none may be left out:

| `type` | Takes |
|---|---|
| `text` | with a `pattern`, a short value that fits all of it, like a version; without, up to 2,000 characters |
| `number` | a number, between `min` and `max` if you set them |
| `choice` | one of `options` |
| `session` | a session the space can see |

You press, and the session starts. Once you have made a link that lets others change the space, Rove first shows you the values and the whole prompt above the page, because someone else's text may have pressed the button. That stays so after you stop the link. You can turn the question off for one button, unless it takes free text; people with that link can then press it without asking you, too.

In the page, `rove.run("release", { version: "1.2.0" })` answers with a `state`:

| `state` | |
|---|---|
| `started` | the session is at work |
| `waiting` | someone who came in through a link pressed it, and it is in your Inbox |
| `declined` | nothing started: you said no, or had not yet answered for another press |

`rove.runs.on(fn)` gives the newest runs and calls again when one changes: later each is `done`, `failed` or `declined`.

## Let other people in

Press **Share** above the page, make a link and send it. They open it in a browser and type a name; they need no account and no Rove. From a shell it is `rove api space-share --space local.release-board/board --role view`.

| Link | They can |
|---|---|
| Can view | see the page and everything in it |
| Can operate | also change the data and press the buttons; a press waits in your Inbox until you agree, unless you turned the question off for that button |

They see this space and the title and state of the sessions it shows, and nothing else of yours: no files, no terminals, not your computer's name. They cannot change the page itself, or the outside data under `ext/`.

There is one link of each kind. Its address is shown only when you make it; a new one ends the old one. **Stop sharing** or `rove api space-unshare` ends it at once, and one nobody opens for 30 days ends by itself.

Your computer has to be on with `rove --web` running. Everything they load comes over your computer's upload: a large page that several people open at once takes minutes on a slow upload, and on a very slow one some of them are cut off. On an iPhone they need iOS 26, and in Safari on a Mac Safari 26.

An agent that reads a space people could change is told that strangers may have written what is in it.

## What a page can do

The page has no network, no access to your files, your login or the rest of Rove. It reads and writes its own data and sees the sessions the space started, by title and state. Anything from outside is fetched by a small script beside the page, `data.mjs`, that Rove runs while the space is installed. That script is an ordinary program on your computer, like any [mod](MOD-AUTHORING.md).

The script needs macOS or Linux. On Windows the page works without it.

## Write one by hand

A space is a mod with a `[[spaces]]` entry:

```toml
id = "local.release-board"
name = "Release board"
version = "0.1.0"
min_rove_version = "0.9.347"

[[spaces]]
id = "board"
title = "Release board"
icon = "rocket"   # a Rove icon name
dir = "web"       # holds index.html
sessions = "own"  # own | repo:<absolute path> | all

# [[spaces.jobs]] goes here: see "Buttons that start work"

[process]         # optional: brings outside data in
command = ["node", "data.mjs"]
platforms = ["macos", "linux"]
```

The page talks to Rove through `window.rove`:

```html
<ul></ul>
<script type="module">
  await rove.ready
  rove.data.on("card/", (rows) => {
    document.querySelector("ul").replaceChildren(...rows.map(({ value }) => {
      const item = document.createElement("li")
      item.textContent = value.title
      return item
    }))
  })
  await rove.data.set("card/1", { title: "Write the notes" })
</script>
```

Keys that start with `ext/` hold outside data. Only the space's own process and agents write them, with `rove api space-set`; a page cannot. Types for `window.rove` are `SpaceApi` in [the mod SDK](MOD-SDK.md). Every command is in the [API reference](API.md).
