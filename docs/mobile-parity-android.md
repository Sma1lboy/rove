# Android parity with the web phone layout

The web client at 390 wide (`packages/rove-web`, narrow layout below 560 px) is the reference for what `packages/rove-android` should offer. A routine updates this page each run; open `[routine] parity-android:` PRs carry the work in progress. The iOS page is [`mobile-parity-ios.md`](mobile-parity-ios.md).

Last run: run 13, 2026-12-14, `main` at `02c96aaf9`, rove 0.9.335. Run 10's inventory PR (#2629) was closed and runs 11 and 12 opened nothing, so this page jumps from run 9.

## What is compared changed

Since #2559 (2026-12-02) the Android app is a shell around rove-web: after pairing it opens that computer's `rove --web` page full screen in a WebView ([`ANDROID.md`](ANDROID.md)). The person sees the web phone layout itself, so a feature the web phone layout gains is in the app the same day. The native Compose screens are still in the source and only show with the debug extra `--ez native_ui true`.

This page therefore tracks two things: the screens the shell draws itself, and the browser features the web phone layout uses that a WebView only has if the shell wires them. Shell code is in `app/src/main/java/run/rove/mobile/shell/`.

The run 9 tables (what the native screens lacked, op by op) stopped being updated. They are in git history at `2f7288a04` of this file.

## Screens the shell draws

| Screen | When | Status |
| --- | --- | --- |
| Pairing | first launch, or after forgetting the last computer | Material 3 since #3486: Scan QR code, Enter pairing code, a link field with paste, Try a demo |
| Enter pairing code | Pairing, or Computers › Pair another computer | #3486: the eight characters the computer shows under Connectors › Other devices, claimed through the relay's own loader page. Before, Android could only scan or paste a link |
| Computers | the computer name beside `[ rove ]`, or two fingers held on the page | #3486: follows the page's light or dark, and Forget asks first |
| Could not reach the computer | the page fails to load | #3486: Material buttons for Retry and Switch computer |
| QR scanner | Scan QR code | zxing's stock screen. #3489 keeps it upright; it was forced to landscape. The grey mask and red laser line are still zxing's |
| Launcher icon, opening screen | home screen, cold start | #3489: adaptive icon with a monochrome layer, and the window starts in the paper colour instead of white. The themed icon was not looked at on a launcher that draws one |
| Demo strip | Try a demo | unchanged this run |

## Browser features the web uses

Status: **wired**, **PR** (open), **missing** (the shell can do it), **needs backend**, **not checked**.

| Feature | Web code | Shell |
| --- | --- | --- |
| Microphone for hold to talk | `voice/` | wired: granted to the paired origin only, Android asks once. Needs https, so relay or a tunnel |
| Haptics | `rove-ui/src/haptic.ts` → `messageHandlers.haptic` | wired |
| Switch computer, computer name | `rail-phone.tsx`, `relay-shell.ts` → `messageHandlers.shell` | wired |
| Page colour on the system bars | `theme-color` meta | wired |
| Links to other sites | `window.open`, `target=_blank` | wired: the system browser |
| Downloads | `<a download>`, blob links | wired: the share sheet |
| Copy | `navigator.clipboard.writeText` | wired, including on a LAN `http://` page where WebView leaves `navigator.clipboard` out |
| Attach › Photos, Files | `rove-ui/src/attach.tsx`, `<input type=file>` | wired: the system picker. Opened in run 13 |
| Attach › Camera | `attach.tsx`, `<input capture="environment">` | wired since #3488: asks for the camera, takes the photo, hands it to the page. Before, it opened the photo picker, because `FileChooserParams.createIntent()` ignores `capture` |
| Back | none: rove-web keeps no browser history | **PR** [#3490](https://github.com/Sma1lboy/rove/pull/3490). On `main`, Back inside a session, a Settings page or a sheet leaves the app. The PR presses the page's `data-nav` back or close control, or sends Escape to the open dialog |
| The native attach sheet | `native-attach.ts` → `messageHandlers.attach` | missing: iOS draws its own sheet through this channel; Android shows the web's sheet |
| Sessions for a home screen widget | `ios-widget.ts` → `sessions:` on the shell channel | missing: the shell ignores the message and there is no Android widget |
| Notifications | `web-push.ts`, Web Push with a service worker | **needs backend**: WebView has no Web Push and the bridge has no FCM channel |
| Paste an image into the terminal | `terminal-view.tsx`, `navigator.clipboard.read` | not checked |
| Browser panel through the relay | `local-proxy-client.ts`, a service worker | not checked |
| Mac host channel | `mac-host.ts` → `messageHandlers.roveMac` | not planned: Rove Desktop only |

## Pages

The pages are the web's. Run 13 did not run `bun run tour -- --viewports phone`; the iOS page lists what the tour covers. Opened in the shell on the emulator this run: the session list, a session's terminal with the attach sheet, a row's long-press menu, Inbox, Settings and Settings › About, and Connectors › Other devices on the desktop side to get a code.

## Next run

1. After #3490 merges, change the Back row to wired and check the predictive back preview on the session list.
2. Notifications need a decision first: FCM in the bridge, or local notifications only while the app is open.
3. The QR scanner screen: replace zxing's stock screen with one drawn in the app's own style.
4. Check paste image and the Browser panel through the relay on an https page.
5. A home screen widget fed by `sessions:`, as iOS has.

## Found in run 13, web side

- rove-web has no back hook a shell can call. A shell has to find a `data-nav` button in the DOM and click it. An event or a function the page exposes would hold up better than that.
- The attach sheet's Camera row depends on `capture`, which a WebView ignores unless the shell handles the file chooser itself.

## How it was checked

Emulator `rove_test` on allen, Android 15, WebView 124, sized with `wm size 1024x2216` at density 420 (390x844 dp). A throwaway `rove --web --port 7979` in its own `HOME` on allen is the computer; the app pairs to it through the hosted relay, with `pairing.decide` sent to the bridge to approve the phone.

- The checkout on allen needs `bun run setup` before `packages/rove-android/scripts/build-demo-web.sh`, or the build stops on `@gespenst/core/headless`.
- The emulator's animation scales are 0 by default there, which draws a progress spinner as a dot. Set the three scales to 1 for screenshots and back to 0 after.
- The stock camera app has no Cancel label; leave it with Back.
- With the keyboard open, the first Back closes the keyboard. That is the system's, not the app's.
