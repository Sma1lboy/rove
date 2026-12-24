# Write a space by hand

A [space](SPACES.md) is a page, the data Rove keeps for it, and an optional script that brings values in from outside.

![A page reads and writes data through window.rove, and a script puts an npm version into the same data](assets/automation/space-parts.svg)

Start from a working one, then edit the files it names:

```bash
rove api space-create --title "Reading list"   # prints the page and manifest paths
rove api space-check --space local.reading-list/board   # opens the page and returns its errors
```

`space-check` needs Rove open in a browser.

## The manifest

`rove-mod.toml` makes the folder a mod with a `[[spaces]]` entry:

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

[process]         # optional: brings outside data in
command = ["node", "data.mjs"]
```

`sessions` says which sessions the page can see, by title and state. Add `[[spaces.jobs]]` for [buttons that start work](SPACES-BUTTONS.md).

## The page

It talks to Rove through `window.rove`:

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

The page has no network, and no access to your files, your login or the rest of Rove. Types for `window.rove` are `SpaceApi` in [the mod SDK](MOD-SDK.md).

## Data from outside

**`data.mjs` is an ordinary program on your computer**, like any [mod](MOD-AUTHORING.md). Rove runs it while the space is installed.

It writes keys that start with `ext/`. Agents can write them too, with `rove api space-set`. A page cannot, and neither can you from your own terminal: that answers `SPACE_FORBIDDEN`.

The sample script runs on macOS, Linux and Windows.

## See also

- [Every space command](API-TRACKING.md)
- [Write a mod](MOD-AUTHORING.md)
