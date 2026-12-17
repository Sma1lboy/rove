# Android parity with the web phone layout

The web client at 390 wide (`packages/rove-web`, narrow layout below 560 px) is the reference for what `packages/rove-android` should offer. A routine updates this page each run; open `[routine] parity-android:` PRs carry the work in progress. The iOS page is [`mobile-parity-ios.md`](mobile-parity-ios.md).

Last run: run 14, 2026-12-17, compared at `81c95189f` and updated at `8c5074f23`, rove 0.9.341. "Before" below is run 13's `main`.

## What is compared changed

Since #2559 (2026-12-02) the Android app is a shell around rove-web: after pairing it opens that computer's `rove --web` page full screen in a WebView ([`ANDROID.md`](ANDROID.md)). The person sees the web phone layout itself, so a feature the web phone layout gains is in the app the same day. The native Compose screens are still in the source and only show with the debug extra `--ez native_ui true`.

This page therefore tracks two things: the screens the shell draws itself, and the browser features the web phone layout uses that a WebView only has if the shell wires them. Shell code is in `app/src/main/java/run/rove/mobile/shell/`.

The run 9 tables (what the native screens lacked, op by op) stopped being updated. They are in git history at `2f7288a04` of this file.

## Screens the shell draws

| Screen | When | Status |
| --- | --- | --- |
| Pairing | first launch, or after forgetting the last computer | **PR** [#3662](https://github.com/Sma1lboy/rove/pull/3662): one Scan button, with the code, the link and the demo as rows under it. Before: four controls of the same weight and a bare link field |
| Enter pairing code | Pairing, or Computers › Pair another computer | done in #3486: the eight characters shown under Connectors › Other devices, claimed through the relay's own loader page |
| Computers | the computer name beside `[ rove ]`, or two fingers held on the page | #3486: follows the page's light or dark, and Forget asks first. #3661: on the relay, picking another computer opens it; before, nothing happened |
| Sessions widget | Home screen | #3661: how many sessions need you, failed or run, and which. Tap one to open it |
| Widgets drawn by mods | Home screen, and the Lock screen where the phone has Lock screen widgets | #3661: same layouts, colours and permissions as on iPhone ([Widgets](MOD-WIDGETS.md)) |
| Connecting | a computer's page is loading | **PR** [#3662](https://github.com/Sma1lboy/rove/pull/3662): names the computer. Before: a blank page |
| Could not reach the computer | the page fails to load | **PR** [#3662](https://github.com/Sma1lboy/rove/pull/3662): looks again every 3 s and opens by itself. Before: a dead end until Retry was tapped, with the tokened link still readable by TalkBack behind it |
| QR scanner | Scan QR code | **PR** [#3662](https://github.com/Sma1lboy/rove/pull/3662): the app's own screen, with a frame, a light switch and a notice on a code that is not Rove's. Before: zxing's stock screen |
| Launcher icon, opening screen | home screen, cold start | #3489: adaptive icon with a monochrome layer, and the window starts in the paper colour instead of white. The themed icon was not looked at on a launcher that draws one |
| Demo strip | Try a demo | unchanged this run |

## Browser features the web uses

Status: **wired**, **PR** (open), **missing** (the shell can do it), **needs backend**, **not checked**.

| Feature | Web code | Shell |
| --- | --- | --- |
| Microphone for hold to talk | `voice/` | wired: granted to the paired origin only, Android asks once. Since #3661 also on a LAN `http://` page, where the app records for the page |
| Haptics | `rove-ui/src/haptic.ts` → `messageHandlers.haptic` | wired |
| Switch computer, computer name | `rail-phone.tsx`, `relay-shell.ts` → `messageHandlers.shell` | wired |
| Page colour on the system bars | `theme-color` meta | wired. The sign-in page names no colour, so #3661 falls back to the page's background; that let a site in the Browser panel colour the bars too, fixed in [#3662](https://github.com/Sma1lboy/rove/pull/3662) (**PR**) |
| Links to other sites | `window.open`, `target=_blank` | wired: the system browser |
| Downloads | `<a download>`, blob links | wired: the share sheet |
| Copy | `navigator.clipboard.writeText` | wired, including on a LAN `http://` page where WebView leaves `navigator.clipboard` out |
| Attach › Photos, Files | `rove-ui/src/attach.tsx`, `<input type=file>` | wired since #3661. Run 13 called this wired because the picker opened, but the picked photos never reached the page |
| Attach › Camera | `attach.tsx`, `<input capture="environment">` | wired since #3488: asks for the camera, takes the photo, hands it to the page. Before, it opened the photo picker, because `FileChooserParams.createIntent()` ignores `capture` |
| Back | none: rove-web keeps no browser history | wired: #3490 presses the page's back or close control, or sends Escape to the open sheet. Since #3661 the list shows Android's preview of the Home screen during the gesture |
| The native attach sheet | `native-attach.ts` → `messageHandlers.attach` | not planned: the web's own sheet now does the same here, apart from the location card (see Next run) |
| Sessions and mods for a home screen widget | `ios-widget.ts`, `widget-feed.ts` | wired since #3661 |
| Notifications | `web-push.ts`, Web Push with a service worker | **needs backend**: WebView has no Web Push and the bridge has no FCM channel |
| Paste an image | `navigator.clipboard.read` | wired since #3661, on the relay and on a LAN address |
| Browser panel through the relay | `local-proxy-client.ts`, a service worker | works without help from the shell: a page on the computer's `localhost` loaded and ran its script |
| Mac host channel | `mac-host.ts` → `messageHandlers.roveMac` | not planned: Rove Desktop only |

## Pages

The pages are the web's. Run 14 opened these in the app over the relay, and one Back returned to the list from each: Routines, Connectors, the Mods sheet, Session archive, Bots, Settings, Inbox, Update, Computers and New session. Also opened: every Settings page except Dev (General, Appearance, Notifications, Widgets, Keybindings, Engines, Voice, Auto routing, About, Feedback), and every view of a session (Terminal, Chat, Bot, Context, Files, Diff, Browser).

Most had little data in them. Not opened: a bot's chat or a group with messages, a pull request, a mod's own page, Machines, Usage.

## Next run

1. Notifications need a decision first: FCM in the bridge, or local notifications only while the app is open.
2. The location card that the iPhone app offers needs a new Android permission, so ask the owner first.
3. Sites that refuse to be embedded stay blank in the Browser panel. Rove Desktop uses a native view for them.
4. `_roveShell` is an `addJavascriptInterface` object, so any frame can call it. Move it to the top-page-only listener `PageHost` uses.
5. On a real phone: speech, the scanner's light, Lock screen widgets. None of these can be checked on the emulator. Android 14 and older were not checked either.

## Found in run 14, web side

- Settings › Widgets says "iPhone" on Android: "Sync to this iPhone", and the steps for adding a widget are the iPhone's.
- `rove-open-task` opens the session behind an open Settings sheet. The Android shell closes the sheet first; iOS was not checked.
- The sign-in page has no `theme-color`.
- rove-web still has no back hook a shell can call, so the shell looks for `data-nav` buttons.
- `android.yml` does not run when rove-web moves a file an Android test reads. `PairCodeTest` failed on `main` that way until #3661.

## How it was checked

Emulator `rove_test` on allen, Android 15, WebView 124, sized with `wm size 1024x2216` at density 420 (390x844 dp). A throwaway `rove --web --port 7979` in its own `HOME` on allen is the computer; the app pairs to it through the hosted relay, with `pairing.decide` sent to the bridge to approve the phone.

- The checkout on allen needs `bun run setup` before `packages/rove-android/scripts/build-demo-web.sh`, or the build stops on `@gespenst/core/headless`.
- The emulator's animation scales are 0 by default there, which draws a progress spinner as a dot. Set the three scales to 1 for screenshots and back to 0 after.
- The stock camera app has no Cancel label; leave it with Back.
- With the keyboard open, the first Back closes the keyboard. That is the system's, not the app's.
- To show the scanner a code, start the emulator with `-camera-back virtualscene -no-snapshot-load`, put the picture on the scene's wall, and move the camera with the emulator's gRPC `setPhysicalModel`.
- Force-stopping the app empties its widgets on Android 15. After installing a new build, restart the launcher before judging a widget.
