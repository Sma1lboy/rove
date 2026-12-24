# Building a Rove mod

A "mod", "模组", "extension" or "plugin" in one-line requests means the same thing here: a
directory you own, with a `rove-mod.toml`, that Rove loads. Build it as a new
directory by default. Do not change Rove's source to add a feature that a manifest can
express. The full contract is `docs/MOD-AUTHORING.md` in the Rove repo; this page is
the working order and the traps.

## Pick the surface

| The request | Declare |
|---|---|
| a command run on demand | `[[actions]]` (`id` has no dots; `command` is argv) |
| react to something that happened | `[[events]]` with `on = "task.created"` and so on (async; never blocks) |
| a terminal pane beside the engine | `[[panes]]` (cwd is the task worktree) |
| a setting the user edits | `[[settings]]` (read with `. "$ROVE_MOD_CONFIG_DIR/.env"`) |
| a web page that keeps data (a board, a tracker), alone or with other people | a space: `rove api space-create`, see [`spaces.md`](spaces.md) |
| a page of its own on the rail, in TUI and web | `[process]` (one long-lived process drawing element trees) |
| an iPhone Home or Lock Screen widget (小组件): a to-do list, a countdown, anything | `[[widgets]]` + `layout.json`; test with `rove mod widget <mod>.<widget>` (`docs/MOD-WIDGETS.md`) |

## A panel in two files

"Add a panel that shows X", "give me a button that does Y": that is a mod with a `[process]`, a
small program of yours that Rove draws natively in the TUI and the web at
once. No daemon restart, no Rove source change. Put it in its own directory
(`~/.config/rove/mods/<name>/` unless the user names one), two files:

```toml
# rove-mod.toml
id = "local.todo-board"
name = "Todo board"
version = "0.1.0"
min_rove_version = "0.9.0"
platforms = ["linux", "macos", "windows"]

[process]
command = ["node", "mod.mjs"]
```

```js
// mod.mjs: JSON lines on stdio. stdout is the protocol; log to stderr.
import { execFileSync } from "node:child_process"
import { createInterface } from "node:readline"

const rove = (...args) => JSON.parse(execFileSync(process.env.ROVE_BIN_PATH, ["api", ...args], { encoding: "utf8" }))
function draw() {
  const { tasks } = rove("list", "--fields", "id,title")
  const tree = { type: "box", gap: 1, children: [
    { type: "text", text: `${tasks.length} tasks`, bold: true },
    ...tasks.slice(0, 30).map((t) => ({ type: "text", text: t.title, tone: "muted" })),
    { type: "button", key: "refresh", label: "Refresh" },
  ] }
  console.log(JSON.stringify({ type: "pane", id: "main", title: "Todo board", tree }))
}
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line) // {"type":"press","pane","key"} | {"type":"submit",…,"value"} | {"type":"event","event"}
  if (msg.type === "press" && msg.key === "refresh") draw()
})
console.log(JSON.stringify({ type: "subscribe", events: ["task.created", "task.changed"] }))
draw()
```

```bash
rove mod link ~/.config/rove/mods/todo-board   # once; it appears in the rail under its `name` within a second
rove mod log local.todo-board                  # a refused tree or a crash says why here
```

- The whole vocabulary: `box` (`direction` row/column, `gap`, `padding` 0-3,
  `border`, `children`), `text` (`text`, `tone`, `bold`), `button` (`key`,
  `label` ≤40), `input` (`key`, `placeholder`, `value`), `menu` (`key`, `label`,
  `items: [{key, label, checked?, disabled?}]`, optional `other: {key, label, placeholder?}`).
  Menus open locally. Handle `press` on enabled item keys and `submit` on the
  custom key. All keys must be unique in the tree. Allow up to 1,024 entries
  across menus and keep each label within 40 characters. `tone` is `info`,
  `success`, `warning`, `error` or `muted`. Anything else refuses the whole
  tree and the last good one stays up. No table or list element: build rows
  from boxes. If the request needs more than this, say so instead of faking it.
- Saving the file named in `command` restarts the mod on the new code; so does
  editing the manifest. Nothing else to run. The mod's state is its process's:
  keep what must survive a restart in `$ROVE_MOD_STATE_DIR`.
- A mod draws on its own rail page only. It cannot add to a task row (that is
  `row-token`, `side-panel.md`) or change an existing Rove screen.
- Any language works; it is only the wire. Details:
  `docs/MOD-PROCESS.md`.

## Steps

0. `rove mod list` first. Rove ships first-party mods (Kanban; Issues, which lists a
   project's GitHub issues, starts a session from one and queues PRs awaiting review).
   If one covers the request, say so and offer `rove mod install <id>` instead of
   building a copy.
1. Create `<dir>/rove-mod.toml` with `id`, `name`, `version`, `min_rove_version`,
   and `platforms`. Put the directory outside the repo the mod works on, by default
   `~/.config/rove/mods/<name>/`.
2. Write the surface's command(s) next to it.
3. `rove mod link <dir>`. Read its output: a bad manifest is refused here with the
   field name.
4. `rove mod list`. A row ending in `[manifest unreadable]` means the manifest did
   not parse. Fix it and link again.
5. Run each action yourself: `rove mod action invoke <id>.<action> [args]`.
6. For a `[process]`, check the first frame without Rove: `node mod.mjs < /dev/null` with
   `ROVE_MOD_CONFIG_DIR` set, and confirm a `{"type":"pane",...}` line comes out.
7. Tell the user where it shows up. While a `[process]` has a pane open, the rail lists it
   under the manifest's `name`, in the TUI and the web, with no restart or reload. Pick
   that `name` as the label the user should see.

## Traps seen in practice

- **`settings[].default` must be a non-empty string.** Omit `default` for an empty
  setting. An invalid value leaves the row as `[manifest unreadable]`.
- **Relink after a version or id change.** Editing the manifest restarts the mod's process, but
  `link` is what re-reads the version.
- **Action invokes do not appear in `rove mod log`** (only `[[events]]` and process runs
  do). Check the action's own output, or the file it writes.
- **Settings live in `rove mod config-dir <id>`/`.env`**, `KEY=value`, one per line.
  Write it there; do not hard-code paths.
- **`[process]` stdout is the protocol.** Log to stderr. `import.meta.dirname` needs Node
  20.11 or later.
- **A widget is its own small mod.** It needs no page, session or repo. Copy the closest
  of the widget examples (`docs/MOD-WIDGETS.md` lists them: checklist, meeting, score,
  count, mail, messages, countdown), change the script and `layout.json`, give it
  `colors` when the user names a look, and run
  `rove mod widget` until it exits 0. The user then turns it on in the Rove iPhone app
  (Settings → Widgets) and adds it from the Home Screen; you cannot do that part.
- **Other surfaces show elsewhere.** Actions, events and settings draw nothing on the
  rail: if the user expects to see something there, the mod needs a `[process]`.
- **Do not confuse a Rove mod with the Claude Code `plugin-authoring` skill.** That
  one covers Claude Code's own interface mods. Rove mods are this file.
- **`command` is argv.** No pipes or globs in actions, events, startup, or the process. Put
  pipelines in a script. Panes are the exception: they run through `sh -ilc`.
- **Actions run in `$ROVE_MOD_INVOKE_CWD`.** `cd` there before any `git` or `gh`
  call. Call back into Rove through `$ROVE_BIN_PATH`, not a bare `rove`.
- **Never write durable state under `$ROVE_MOD_ROOT`.** Use `$ROVE_MOD_STATE_DIR`.

- **GitHub work reads `gh`.** Do not route issues or PRs through the daemon's issue store, which
  belongs to the Kanban mod.

## Testing without side effects

Do not invoke an action that creates or deletes a task, or writes to GitHub, just to
test it. Test the error paths first (no argument, bad input): they fail before any
side effect. Run the success path only when the user names it in that turn.

## Publishing

Only when the user asks: a public repo with the topic `rove-mod`, installed by
`rove mod install owner/repo`.
