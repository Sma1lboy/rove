# Android parity with the web phone layout

The web client at 390 wide (`packages/rove-web`, narrow layout below 560 px) is the reference for what `packages/rove-android` should offer. A routine updates this page each run; open `[routine] parity-android:` PRs carry the work in progress.

Last run: run 10, 2026-12-03, `main` at `5ae3a206ce`. Run 9 was 2026-11-30 at `2f7288a04`.

## What the table tracks from run 10

Since #2559 (2026-12-02) the Android app is a WebView shell around rove-web, like the iPhone app since #2272: after pairing it opens that computer's `rove --web` page full screen, so the user sees the web phone layout itself ([`ANDROID.md`](ANDROID.md)). The native Compose screens are still in the source and run only with the debug extra `--ez native_ui true`.

So whatever the web phone layout adds, the app has at once; nothing needs porting to native screens any more. From this run the table records one thing: whether each browser capability the web phone layout uses is wired up in the shell. The shell code is in `app/src/main/java/run/rove/mobile/shell/`, mostly `WebShellView.kt` and `WebShellHelpers.kt`.

Run 9's table of native-screen features is retired; it is in git history (this file at `fa6c3ceb50`). Two PRs still open from before the shell, #1996 (Settings › Engines install) and #1998 (engine marks on task rows), change native screens no user sees now.

## Pages and states

Listed with `bun run tour -- --viewports phone`: 44 shots, none failed, no manifest misses. Each is a page or state of the web phone layout, and the shell shows the same pages.

| Page | Tour name |
| --- | --- |
| Sign in, first run | `sign-in`, `welcome` |
| Session list (rail), its group and sort menus | `sidebar`, `rail-view-sort`, `rail-view-state` |
| Session page: Terminal, Diff, Compare | `task-terminal`, `panel-diff`, `page-compare` |
| Inbox | `inbox` |
| New session and its project and engine menus | `new-task`, `new-task-project`, `new-task-project-menu`, `new-task-engine-menu` |
| Routines (with empty state), Kanban, Issues, Extensions | `routines`, `empty-routines`, `kanban`, `issues`, `extensions` |
| Settings sections | `settings-general`, `-appearance`, `-notifications`, `-snippets`, `-keys`, `-engines`, `-autoRouting`, `-voice`, `-connectors`, `-plugins`, `-about`, `-feedback`, `-dev` |
| Bridge lost | `bridge-lost` |

Not covered by the tour and not opened this run: the session page's Chat, Files, Context and Browser panels, and the Sessions, Search, Machines, Usage and Update pages. Run 9's table in git history has their entries.

Web phone changes since run 9, by commit title, all live in the shell as is: group and sort menus on the rail (#2591, #2564, #2567, #2578, #2579); the app says session and workspace (#2611); Chat shows transcript images, fills the first screen and pages back (#2622, #2582, #2584), and is offered only for engines it can read (#2575); Context rows light their part of the bar (#2621); Routines rows and Kanban restyled (#2601, #2592, #2586); Tabler icons everywhere (#2581); custom engine icons (#2565, #2566); New session wave with a setting to turn it off (#2577, #2580, #2585); the Browser panel reaches the host's localhost through the relay (#2589, #2599); sessions in an E2B sandbox and plain folders on other machines (#2623, #2617).

## Shell capabilities

Status: **wired**, **PR open**, **missing** (the shell could do it), **needs backend**, **not planned**, **not verified**.

| Capability the web uses | Web code | Shell |
| --- | --- | --- |
| Microphone (hold to talk) | `voice/` | wired: `RECORD_AUDIO` asked once, granted only to the paired origin (#2559) |
| Live captions (Web Speech) | `voice/captions.ts` | not verified: Android WebView is expected to have no `SpeechRecognition`, so captions stay off while the recording is still transcribed on the computer. Would need a native `SpeechRecognizer` bridge |
| Haptics | `ui/haptic.ts` → `messageHandlers.haptic` | wired: the shim maps it to `performHapticFeedback` |
| Page colour, system bars | `theme-color` meta | wired: the shim reports the meta, the shell paints edge to edge with it |
| Safe areas, keyboard | `viewport.ts` | wired: the shell pads by `safeDrawing`, since WebView before 139 reports 0 for `env(safe-area-inset-*)` |
| Outside links open in the browser | `window.open`, `target=_blank` | wired: other origins go to an `ACTION_VIEW` intent |
| Relay loader page | `relay-shell.ts` | wired: bundled in the app (#2559) |
| Downloads (Chat export) | `<a download>`, `blob:` | wired: share sheet through `FileProvider` (#2559) |
| Files' PDF open | `artifact-view.tsx` blob link `target=_blank` | wired: share sheet; the file has no name, because the link carries no `download` name (web side, same as iOS) |
| Attachment picker, camera | `attachments.tsx` `<input type=file>` | not verified: `onShowFileChooser` opens the system picker; no camera choice is offered |
| Copy to clipboard | `navigator.clipboard.writeText` (8 places) | **PR open** [#2628](https://github.com/Sma1lboy/rove/pull/2628): over LAN `http://` the page is no secure context and every Copy threw; the shell now supplies `writeText` for the paired page's main frame |
| Paste into the terminal | `navigator.clipboard.read` | needs https: works over the relay, not over LAN http (same as iOS) |
| Notifications | `web-push.ts` (Web Push + service worker) | **needs backend**: WebView has no Web Push and the bridge has no FCM channel |
| Browser panel's localhost over the relay | service worker (#2589) | not verified: Android WebView runs service workers, unlike `WKWebView` |
| Back gesture | page history | wired: Back steps back in the page, then leaves the app |
| Switch computer | `messageHandlers.shell` | wired: the computers sheet, or a two-finger hold |
| Mac host channel | `mac-host.ts` → `messageHandlers.roveMac` | not planned: Rove Desktop only |

## Next run

1. Mark copy wired once #2628 merges.
2. In a real `rove --web`, try the attachment picker, the relay Browser panel and hold to talk's captions, then set their status.
3. Notifications need a direction first: FCM through the bridge, or local notifications only while the app is open.
4. Decide what to do with #1996 and #1998, which change hidden native screens.

## How it was verified

- Emulator: allen's `rove_test` (API 35), sized with `wm size 1024x2216` (390x844 dp). allen has no checkout of yours: clone with `--reference ~/ci/rove-android` into a separate folder and build with `JAVA_HOME=/opt/homebrew/opt/openjdk@21`.
- Shell checks without a bridge: serve a probe page from allen with `python3 -m http.server 8731 --bind 127.0.0.1`, then `adb shell am start -n run.rove.mobile/.MainActivity --ez reset_pairing true --es pair_link 'http://10.0.2.2:8731/#token=x'`. `10.0.2.2` is not loopback, so the page is no secure context, like a LAN pairing. The page runs the web code under test in a `setTimeout`.
- Android 13+ shows its own overlay with the copied text, which is the proof the system clipboard got it; `KEYCODE_PASTE` into an input focused without a tap does not paste.
- Run 9's native-screen notes (fixture bridge, tunnels, fake engines) are in this file at `fa6c3ceb50`.
