# Native (Go + MyGo) vs Electron desktop — performance comparison

One command runs both **production** builds against the same fake `rove --web`
bridge and the same seeded data, alternates sides, and writes a markdown table
plus raw JSON.

```sh
# Formal run: 5 iterations per item (the default)
bun packages/rove-native/tools/perf/perf.ts --out /tmp/rove-perf

# Trial / smoke: one iteration per item, numbers are not statistically meaningful
bun packages/rove-native/tools/perf/perf.ts --trial --out /tmp/rove-perf-trial

# One item only, one side only
bun packages/rove-native/tools/perf/perf.ts --trial --side native --only long --no-build \
  --native-app "/path/to/Rove Native Preview.app/Contents/MacOS/rove-native" --out /tmp/rove-perf-smoke
```

Output:

- `<out>/REPORT.md` — median (worst) table + what is / is not apples-to-apples
- `<out>/raw.json` — per-iteration values and summaries
- `<out>/screenshots/` — per-side screenshots at the end of each scenario
- `<out>/logs/` — native log (including `MYGO_FRAME_STATS` if enabled) and
  Electron launch metadata / size check

Options: `--iterations N` (default 5), `--trial` (1 iteration, marked
**试跑，不算数**), `--only a,b`, `--side native|electron|both`,
`--idle-ms N` (default 60000), `--soak-ms N` (default 600000),
`--scroll-ms N` (default 3000), `--out DIR`, `--no-build`,
`--web-dist DIR`, `--native-app PATH` (executable inside `Rove Native Preview.app`),
`--electron-app PATH` (`Rove.app` bundle), `--frame-stats` (diagnostic only).

## What it builds and launches

Using `--build` behaviour (the default; skip with `--no-build`):

| Side | Artifact | How |
|---|---|---|
| native | `Rove Native Preview.app/Contents/MacOS/rove-native` | `go build` + `internal/desktop/packaging/build-macos-app.sh` |
| Electron | `packages/rove-desktop/release/mac-arm64/Rove.app` | `bun run build` + `electron-builder --mac --dir --arm64 --publish never` |
| web bundle | `packages/rove-web/dist` | `bun run build` in `packages/rove-web` |

The fake bridge (`bridge.ts`) serves the production web bundle from local HTTP
and speaks the real `rove.v1` WebSocket protocol. Both apps connect to it via
`ROVE_NATIVE_URL` / `ROVE_DESKTOP_URL`; neither starts a real daemon. Every
scenario launches the apps with fresh temp `HOME`, user-data directory, socket
and automation endpoint; `~/.rove`, port `7890` and any running Rove desktop
app are never touched. Both windows are requested at 1440×900 content size,
dark `claude` theme, and launched without focus (`ROVE_NATIVE_NO_FOCUS=1`,
Electron `showInactive` preload).

The MyGo terminal `libghostty` cache (if present in the invoking user's cache)
is copied read-only into each temp HOME so the native app does not download it
during a benchmark; user state stays fresh.

## Items and measurements

| Scenario | What is measured |
|---|---|
| `startup` | cold (fresh dirs) and warm (same dirs relaunched) launch → window/page available, and → first typable input |
| `long` | open 1500-message conversation; switch long→short and short→long until the new marker is visible |
| `idle` | 60 s idle on chat page, terminal page, and background (app hidden with `NSRunningApplication.hide()`) — average CPU (all descendant processes) and RSS |
| `scroll` | uniform wheel scrolling of the 1500-message chat: intervals between visible-paint changes (median, p95, worst, % > 20 ms) |
| `stream` | fake bridge streams 45 chunks over ~1.5 s: CPU, peak RSS, and visible-update intervals |
| `typing` | composer: per character input → value in UI (median/p95/worst); terminal: per character input → screen PNG hash change |
| `term` | 200k lines (~26 MB base64) over `term.data`: server-measured send→all acks, average CPU, peak RSS |
| `sidebar` | 300+ session rail wheel scroll frame intervals |
| `diff` | 8000-line working diff open time (panel click → line visible) and scroll frame intervals |
| `soak` | 10 minutes of continuous wheel scrolling + periodic session switches: peak/end RSS and average CPU |
| `size` | `du -sk` of each `.app` bundle (native vs packaged Electron) |

Formal runs use `--iterations 5` (alternating which side goes first each
iteration). Warmup is not counted. Median and worst are reported. Trial runs
(`--trial`, one iteration) are explicitly marked **试跑，不算数**.

## Known asymmetries (read before drawing conclusions)

- **Scroll/stream frame intervals** are measured identically (poll visible
  row signatures: native automation tree vs Electron DOM bounds) but the
  polling transport differs (unix socket vs CDP). Poll overhead favours the
  faster transport. Native internal frame build durations (`MYGO_FRAME_STATS`)
  and Chromium compositor timing are not measured by default; `--frame-stats`
  enables native internal logging (it calls `runtime.ReadMemStats` per frame
  and therefore distorts timing; diagnostics only). During streaming, native's
  tree exposes text/bounds changes at roughly frame cadence (~3× as many
  signature changes as the 45 chunks), while Electron's DOM commits once per
  chunk; stream median intervals are therefore not one-to-one (native's lower
  median means more frequent signature changes), and stream CPU / peak RSS are
  the directly comparable numbers.
- **Startup first-frame** means "automation/CDP reports a usable window/page",
  not a pixel-level first-present timestamp. Both endpoints are coarse.
- **Idle foreground** is not measured because the apps must not steal focus;
  chat/terminal idle are unfocused-but-visible, background idle is hidden.
- **Web terminal engine** is forced to `termEngine: "xterm"` so CDP can drive
  and observe it; production Electron defaults to Ghostty. Terminal throughput
  and typing numbers therefore compare MyGo's native terminal with xterm.js.
- **Terminal typing** uses a full-window PNG hash change (native automation
  `capture` vs Electron CDP screenshot). Capture itself takes ~80 ms here, so
  the number is an upper bound with capture-time resolution; cursor blink can
  also change the hash.
- **Terminal 200k receive time** is server-side send→ack (after parse/write
  callbacks), before final paint. CPU/memory include every descendant process
  of the app (Electron GPU/renderer/helpers included); the shared Bun bridge is
  excluded.
- **Cold start** uses fresh user dirs, not an OS page-cache purge (no sudo).
- The fake bridge returns all 1500 long-chat messages in the first
  `output.read` regardless of `limit`, so both sides materialize the full
  conversation.
- Diff file path is `src/app/big.ts` (not under a `generated/` path) so neither
  client folds it by default.
- Native long chat opens in terminal view for tasks; the driver presses
  `workspace-chat-toggle` when its label is "Switch to chat view". Electron
  chat is opened from the rail row.

## Full-run duration

Per formal iteration, one side spends roughly:

- startup: 2 launches
- warm suite: long/switch + scroll (3 s) + idle chat (idle-ms) + diff (3 s) +
  terminal idle (idle-ms) + terminal typing (~10 chars × capture) + 200k bulk +
  stream (~2 s) + composer typing + sidebar (3 s) + background idle (idle-ms) +
  soak (soak-ms)

With the defaults (5 iterations, idle 60 s × 3, soak 600 s), the soak alone is
5 × 2 × 10 min = 100 min, plus idle 30 min and the other scenarios; expect
roughly **2.5 hours** for a full formal run on this machine. Use `--only`,
`--idle-ms` or `--soak-ms` for shorter runs; the trial run uses one iteration
and is the fast way to prove the harness.
