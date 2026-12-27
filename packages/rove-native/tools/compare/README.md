# Native and web, side by side

Opens rove-web and rove-native on the same bridge and the same made-up data, and takes the same picture of both at 1440×900, 2x.

```sh
bun packages/rove-native/tools/compare/compare.ts
open /tmp/native-compare/index.html
```

It needs macOS, Go, and `bun run setup`. It builds both clients, starts a throwaway home under `/tmp` on free ports, and removes the home and its processes when it ends, also after Ctrl-C. `claude` and `codex` in that home are scripts that print one line, so no model runs. The native window opens in the background and takes no focus.

| Flag | Meaning |
|---|---|
| `--only <regex>` | Scenes to take, by id |
| `--variants light-zh,dark-en` | Any of `light-zh`, `dark-zh`, `light-en`, `dark-en`. Default: all four |
| `--out <dir>` | Default `/tmp/native-compare`. A run replaces only the scenes it takes, so a long comparison can go in batches; the report says which commit each pair is from |
| `--no-build` | Skip both builds; takes the last `dist` of rove-web and needs `--bin` |
| `--bin <path>` | A native app you built yourself |
| `--root /tmp/rove-native-cmp-<name>` | Keep the made-up home there between runs, so each run is short. `--seed` only makes it, `--end` removes it and its processes |
| `--hold` | Keep the bridge up afterwards, until Ctrl-C |

Three scenes are taken at a time, each with its own native window and home. A scene with `offline` or `prefs` runs alone, because it changes the bridge both clients share.

## What comes out

- `pairs/<scene>-<variant>.png`: web left, native right.
- `diffs/`: differing pixels in red. The share only helps to compare one run with the next, since text drawn a pixel lower counts in full.
- `measure.json`: every visible string with its box. Web strings also have the computed font and color. `index.html` lists the strings both sides show.
- `native.log`: what the native app printed.

The exit code is 1 when a scene could not be taken or a process stayed behind. A difference is not a failure.

`REPORT.md` lists every difference found so far, with its status. Update it after each run.

## Adding a scene

Add an entry to `SCENES` in `scenes.ts`. `open` is the title of a session in `chats.ts`; `web` and `native` do the rest of the steps:

```ts
{
  id: "row-hover",
  about: "The pointer on a sidebar row",
  open: "Choose a session store",
  web: (page) => row(page, "Page the audit log").hover(),
  native: (app, id) => app.hover(`session:${id("Page the audit log")}`),
},
```

Native steps find elements by their `.Key(...)`. Sessions and their messages are in `chats.ts`, bots in `seed.ts`.

## What it cannot see

- The real Electron window. The page gets `data-shell="mac-inset"`, as Electron sets it, so the room for the window buttons is right, but the buttons, the menu bar, dialogs and the desktop-only parts of the page (`window.roveDesktop`) are not there.
- The native title bar and right-click menus: macOS draws them, and the capture holds only what the app draws.
- Motion. Each picture is one frame.
- Web sessions open in Chat here. The desktop app opens an agent session in its terminal until you switch; the `engine-terminal` scene shows that.
