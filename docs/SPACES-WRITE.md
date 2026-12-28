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
# placement = ["sidebar", "chat"]  # where it is shown; left out: only the sidebar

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

### One page for each session

A space can be shown [above a chat](SPACES.md#keep-it-above-a-chat) if its manifest says so:

```toml
[[spaces]]
placement = ["chat"]   # or ["sidebar", "chat"] for both
```

`"sidebar"` gives it a row in the sidebar, and `"chat"` offers it under **⋯** in every session. The two are separate; without `placement` it is only in the sidebar. Add `"chat"` only when the space is for use while you look at a session, such as scratch paper.

`placement` needs Rove 0.9.356. Versions 0.9.347 to 0.9.355 refuse the whole manifest, so set `min_rove_version = "0.9.356"`. Later versions warn about a `[[spaces]]` key they do not know and ignore it.

`rove.session` is then `{ id }`, and `null` when the space is opened from the sidebar. Put the id in the key to keep each session's data apart:

```js
const mine = `s/${rove.session?.id ?? "main"}/`
rove.data.on(mine, draw)
```

The id does not change while the page is open. All sessions of a space share its 5 MB.

### Changes that must not get lost

```js
await rove.data.set("stroke/1", points, { keep: true })
```

With `keep`, Rove holds the change in the browser until it is saved. A lost connection, a reload or a closed tab only delays it: Rove sends it again the next time it is open. If it cannot be saved, a note on the page says so.

`rove.data.write([...], { keep: true })` changes up to 100 keys at once.

### Large apps

A page can be a whole app, such as Excalidraw. Bundle it into one script and one stylesheet next to `index.html`, with its fonts as `data:` URLs: the page has no network to load more parts from. Everything together may be 60 files and 20 MB.

## Data from outside

**`data.mjs` is an ordinary program on your computer**, like any [mod](MOD-AUTHORING.md). Rove runs it while the space is installed.

It writes keys that start with `ext/`. Agents can write them too, with `rove api space-set`. A page cannot, and neither can you from your own terminal: that answers `SPACE_FORBIDDEN`.

The sample script runs on macOS, Linux and Windows.

## See also

- [Every space command](API-TRACKING.md)
- [Write a mod](MOD-AUTHORING.md)
