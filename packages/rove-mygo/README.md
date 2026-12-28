# rove-mygo

rove-web, unchanged, running in macOS's JavaScriptCore and drawn by [MyGo](https://github.com/Sma1lboy/mygo), a GPU UI toolkit in Go. There is no browser in it. It is a trial: nothing ships it.

It needs macOS 14 or later on Apple silicon or Intel, Bun, Go 1.27 (`brew install go`) and Xcode's command line tools. From the root of the repository:

```bash
bun run setup
cd packages/rove-mygo
bun run setup    # checks out vendor/mygo, downloads the terminal library and compares its checksum
bun run demo     # packs the app and opens it on demo data
```

| Command | What it does |
|---|---|
| `bun run build` | the page's scripts, the style table and the test app, into `.build/` |
| `bun run bundle` | `.build/Rove MyGo Preview.app`, signed for this machine only |
| `bun run check` | everything below, about 2 minutes; `bun run check pages input` runs parts |
| `bun run check:headless` | bundles the page and opens its main pages without a window, on any system |
| `bun run test` | events, focus and selection of the small DOM |
| `bun run latency` | how long clicks, letters and older messages take, about 2 minutes |

Opened without `--demo`, the app starts `rove --web` from your PATH and works on your real sessions. `ROVE_MYGO_BIN` names another `rove`.

Other people are not affected: `vendor/mygo` holds no Bun workspace, so `bun install`, CI and releases neither fetch nor need it.

[AGENTS.md](AGENTS.md) says how the parts fit, how to add a browser ability and what not to touch.
