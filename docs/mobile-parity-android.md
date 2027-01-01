# Android parity with the web phone layout

The web client at 390 wide (`packages/rove-web`, narrow layout below 560 px) is the reference for what `packages/rove-android` should offer. A routine updates this page each run; open `[routine] parity-android:` PRs carry the work in progress. The iOS page is [`mobile-parity-ios.md`](mobile-parity-ios.md).

Last run: run 18, 2026-12-31, compared at `731ecdcc28`. "Before" below is the app on that `main`.

## What is compared changed

Since #2559 (2026-12-02) the Android app is a shell around rove-web: after pairing it opens that computer's `rove --web` page full screen in a WebView ([`ANDROID.md`](ANDROID.md)). The person sees the web phone layout itself, so a feature the web phone layout gains is in the app the same day. The native Compose screens are still in the source and only show with the debug extra `--ez native_ui true`.

This page therefore tracks two things: the screens the shell draws itself, and the browser features the web phone layout uses that a WebView only has if the shell wires them. Shell code is in `app/src/main/java/run/rove/mobile/shell/`.

The run 9 tables (what the native screens lacked, op by op) stopped being updated. They are in git history at `2f7288a04` of this file.

Since run 15 the web phone layout changed on nearly every page, and the app has all of it as is: one title, list and tab bar for every page (#3807), forms that sit on the bottom edge (#3821), New bot as one full screen (#3817), Machines as a list (#3852), a session's title that opens its menu (#3839), spaces (#4035, #4059), going back to a message (#3891), recordings and Mermaid in Chat (#3888, #3879), and a setting that opens sessions in Chat (#4129).

Since run 17 the web phone layout gained engines installed from inside Rove on the first page (#4503, #4505), a bot's emoji reactions (#4453), a shared link as one chat card (#4445), Add to chat from a marked-up page in the Browser (#4441, #4497), a model or effort pick that switches a running session at once (#4466), and fewer second questions and toasts (#4468 to #4473). The app has them as they are. None was opened in the app in run 18, and marking up a page was not tried: WebView has no `getDisplayMedia`, which `browser-capture.ts` looks for.

Run 17 looked for what stops working inside the app, and for what gives away that it is a web page. [#4391](https://github.com/Sma1lboy/rove/pull/4391) (**PR**) covers what it found: PDFs, downloads, held pictures, held links, links to other sites, and a page that stood still during the Back gesture while the system bars stayed bright around an open sheet.

Run 18 took the largest gap left, notifications. [#4532](https://github.com/Sma1lboy/rove/pull/4532) (**PR**) gives the page `Notification`, so its notices are Android notifications. They come for a few minutes only; the table says why, and what would make them last.

## Screens the shell draws

| Screen | When | Status |
| --- | --- | --- |
| Pairing | first launch, or after forgetting the last computer | #3662: one Scan button, with the code, the link and the demo as rows under it |
| Enter pairing code | Pairing, or Computers › Pair another computer | done in #3486: the eight characters shown under Connectors › Other devices, claimed through the relay's own loader page |
| Computers | the computer name beside `[ rove ]`, or two fingers held on the page | #3486: follows the page's light or dark, and Forget asks first. #3661: on the relay, picking another computer opens it; before, nothing happened |
| Sessions widget | Home screen | #3661: how many sessions need you, failed or run, and which. Tap one to open it |
| Widgets drawn by mods | Home screen, and the Lock screen where the phone has Lock screen widgets | #3661: same layouts, colours and permissions as on iPhone ([Widgets](MOD-WIDGETS.md)) |
| Connecting | a computer's page is loading | #3662: names the computer |
| Could not reach the computer | the page fails to load | #3662: looks again every 3 s and opens by itself |
| QR scanner | Scan QR code | #3662: the app's own screen, with a frame, a light switch and a notice on a code that is not Rove's |
| Launcher icon, opening screen | home screen, cold start | #3489: adaptive icon with a monochrome layer, and the window starts in the paper colour instead of white. The themed icon was not looked at on a launcher that draws one |
| Demo strip | Try a demo | unchanged this run |

## Browser features the web uses

Status: **wired**, **PR** (open), **missing** (the shell can do it), **needs backend**, **not checked**.

| Feature | Web code | Shell |
| --- | --- | --- |
| Microphone for hold to talk | `voice/` | wired: granted to the paired origin only, Android asks once. Since #3661 also on a LAN `http://` page, where the app records for the page |
| Haptics | `rove-ui/src/haptic.ts` → `messageHandlers.haptic` | wired |
| Switch computer, computer name | `rail-phone.tsx`, `relay-shell.ts` → `messageHandlers.shell` | wired |
| The system bars under an open sheet | `rove-ui/src/sheet.tsx`, `dialog-recipes.ts` (`--scrim`) | wired since #4391: the status and gesture bars dim with the page. Before, they stayed the page's colour |
| Page colour on the system bars | `theme-color` meta | wired. The sign-in page names no colour, so #3661 falls back to the page's background; that let a site in the Browser panel colour the bars too, fixed in #3662 |
| Links to other sites | `window.open`, `target=_blank` | wired since #4391: the app that claims the link, else a Custom Tab over Rove |
| Held link | `<a href>` | wired since #4391: open, copy, share. Before, nothing happened |
| Held picture | `<img>` in Files, Chat and the picture viewer | wired since #4391: share, save to Pictures › Rove, copy. Before, nothing happened |
| PDF in Files | `artifact-view.tsx`, `<iframe src="blob:…">` | wired since #4391: drawn in place with `PdfRenderer`, with pinch and double-tap zoom; Open uses the phone's reader. Before, the page said it could not show a PDF, and Open did nothing |
| Downloads | `<a download>`, blob links | wired since #4391: saved to Downloads, with Open. Before, nothing happened on a paired computer: its content policy blocks the `fetch(blob:)` the shell used |
| Copy | `navigator.clipboard.writeText` | wired, including on a LAN `http://` page where WebView leaves `navigator.clipboard` out |
| Attach › Photos, Files | `rove-ui/src/attach.tsx`, `<input type=file>` | wired since #3661. Run 13 called this wired because the picker opened, but the picked photos never reached the page |
| Attach › Camera | `attach.tsx`, `<input capture="environment">` | wired since #3488: asks for the camera, takes the photo, hands it to the page. Before, it opened the photo picker, because `FileChooserParams.createIntent()` ignores `capture` |
| Back | the same steps through browser history (`shell/back/system-back.ts`); the page adds no history inside the apps, so Back runs once | wired: #3490 presses the page's back or close control, or sends Escape to the open sheet. Since #3661 the list shows Android's preview of the Home screen during the gesture. #3759 goes to Sessions from the other tabs. wired since #4391: the page follows the finger where Android reports the gesture (Android 14 and later; checked on 16) and shows what is behind it, sheets shrink, and Back closes the picture viewer first |
| The native attach sheet | `native-attach.ts` → `messageHandlers.attach` | not planned: the web's own sheet now does the same here, apart from the location card (see Next run) |
| Sessions and mods for a home screen widget | `ios-widget.ts`, `widget-feed.ts` | wired since #3661 |
| Notifications while the page runs | `inbox/notify.ts` → `showTaskNotice` in `web-push.ts`, `new Notification(…)` | **PR** [#4532](https://github.com/Sma1lboy/rove/pull/4532): an Android notification under **Needs you** or **Finished**, and a tap opens the session. Before, WebView had no `Notification` and nothing left the page. They stop when the page stops: about 60 s after Rove leaves the screen (Android freezes the process), 300 s after the phone is locked with Rove on screen (WebView freezes a hidden page) |
| Notifications with Rove closed | `web-push.ts`, Web Push with a service worker | **needs backend**: WebView has no `PushManager`, and neither the bridge nor the relay can send through FCM. A foreground service alone would not do it: the process would live, and WebView would still freeze the page after 300 s |
| The app's channels, from the top page only | `messageHandlers.shell`, `.haptic`, `theme-color` | **PR** [#4532](https://github.com/Sma1lboy/rove/pull/4532): through `_roveHost`. Before, `_roveShell` answered every frame, so a site in the Browser panel could rename the computer or open the Computers list |
| Paste an image | `navigator.clipboard.read` | wired since #3661, on the relay and on a LAN address |
| Browser panel through the relay | `local-proxy-client.ts`, a service worker | opens at an address of its own, as in a browser ([ADR 0035](adr/0035-relay-previews-on-their-own-address.md)); not tested in the app: a local relay has no preview address, so the panel only says the port does not open over the relay |
| Mac host channel | `mac-host.ts` → `messageHandlers.roveMac` | not planned: Rove Desktop only |

## Pages

The pages are the web's. Run 14 opened these in the app over the relay, and one Back returned to the list from each: Routines, Connectors, the Mods sheet, Archived sessions, Bots, Settings, Inbox, Update, Computers and New session. Also opened: every Settings page except Dev (General, Appearance, Notifications, Widgets, Keybindings, Engines, Voice, About, Feedback), and every view of a session (Terminal, Chat, Bot, Context, Files, Diff, Browser).

Most had little data in them. Not opened: a bot's chat or a group with messages, a pull request, a mod's own page, Machines, Usage.

The phone layout's pages at run 17, from the tab bar down:

- **Sessions**: the list, its search, a workspace's filter and add menus, a row's held menu.
- **A session**: Terminal, Chat, Context, Files (list, search, an open file), Diff, Browser; the title menu, Share, Views.
- **Bots**, a bot's chat, a group, New bot. **New session**. **Inbox**.
- **More**: Archived sessions, Settings (General, Appearance, Notifications, Widgets, Keybindings, Engines, Voice, About, Feedback), Kanban, Routines, Connectors, Issues, Mods.

Run 18 opened Sessions, Bots, a bot's chat, Inbox, New session and More with the same fixture on a direct address, and each drew and answered taps. Not opened: Kanban, Machines, a space, a group, anything through the relay.

Run 17 used a fixture with sessions, a chat with a picture, a PDF, Markdown and a broken PDF, on a direct address and through a local relay. It opened Sessions, More, Settings, General, Appearance, and a session's Terminal, Chat, Files and Browser. Not opened this run: Bots, Inbox, New session, Kanban, Machines, spaces.

## Next run

1. [#4532](https://github.com/Sma1lboy/rove/pull/4532) merged? Turn its rows into **wired**.
2. Notifications that last need the owner's call. A push through the relay (FCM here, APNs on iPhone) reaches a closed app and covers both phones, and needs a Firebase project and a relay change. A foreground service with the app's own socket to the bridge needs no backend, shows a standing notification, and adds a permission Play asks to have declared; the socket in the source (`data/BridgeClient.kt`) reaches a direct address, not the relay.
3. The location card that the iPhone app offers needs a new Android permission, so ask the owner first.
4. Go through Inbox › Handle all, Machines, a space and a group in the app, and everything once through the relay: run 18 used a direct address only.
5. Media over the relay and the Browser panel over the relay both use a service worker, which WebView has. Neither was tried in the app.
6. Sites that refuse to be embedded stay blank in the Browser panel. Rove Desktop uses a native view for them.
7. On a real phone: notifications on battery (Doze may cut them earlier than the emulator showed), speech, the scanner's light, Lock screen widgets, and the feel of the Back gesture. A OnePlus HD1925 with Android 12 is often plugged into the Mac, but it has been locked each time.

## Found in run 18, web side

- Settings › Notifications: with no `PushManager` the Push switch is off and its hint (`prefs.pushUnsupported`) speaks of https and of adding the page to an iPhone's Home screen. Nothing there says the Sound switch is what turns Android notifications on. Read in the page's strings, not opened in the app.
- A notice's text is the bare state ("Needs input", "Error", "Done"). The question the agent asked is in the Inbox row and not in the notice.

## Found in run 17, web side

- Opening a session, or going back to one, focuses the terminal. On Android that raises the keyboard over half the screen each time, before the person asks to type.
- With a file open in a session, Views › Browser still shows the file.
- Closing a sheet with Back leaves the tooltip of the button that opened it on screen for about a second.

## Found in run 14, web side

- Settings › Widgets says "iPhone" on Android: "Sync to this iPhone", and the steps for adding a widget are the iPhone's. Still so at run 15.
- Run 15: the phone tab bar has no hook a shell can call either. Back reads `data-phone-tabs` and `aria-current`, and `ShellBackTest` pins those.
- `rove-open-task` opens the session behind an open Settings sheet. The Android shell closes the sheet first; iOS was not checked.
- The sign-in page has no `theme-color`.
- rove-web still has no back hook a shell can call, so the shell looks for `data-nav` buttons.
- `android.yml` does not run when rove-web moves a file an Android test reads. `PairCodeTest` failed on `main` that way until #3661.

## How it was checked

Run 18, same MacBook and emulator as run 17:

- A background command is stopped after 30 minutes unless it is started with a longer limit. The emulator and the fixture both went that way in the middle of a 7-minute wait.
- To read the page from the Mac, forward `localabstract:webview_devtools_remote_<pid>` and send `Runtime.evaluate` to the page's `webSocketDebuggerUrl`. To run something inside a frame, pick that frame's execution context by its origin; an `<iframe src="/">` made from the top page loads an error page and proves nothing.
- `rove api engine-report --kind turn-start`, then `turn-complete`, `awaiting-input` or `turn-failed`, makes the page raise a notice. `dumpsys notification --noredact | grep tag=task` lists what reached Android.
- How long a hidden page lives: listen for `freeze` on `document`. It came 300.1 s after `visibilitychange`.
- The emulator has no screen lock, so waking it goes straight to the app: no Lock screen picture.

Run 17 ran on the owner's MacBook, because allen did not answer. The SDK, its Android 16 image (WebView 133) and the `rove_test` emulator are in `/Volumes/External/android`; set `ANDROID_HOME`, `ANDROID_AVD_HOME`, `ANDROID_USER_HOME` and `GRADLE_USER_HOME` to its `sdk`, `avd`, `user-home` and `gradle`. The fixture was `seedAway` (`packages/rove-harness/e2e/away/fixture.ts`) with `startBridge` and `localRelay`, reached with `adb reverse`.

- Check files and downloads on a paired computer, not in the demo: the computer's page has a content policy that blocks `fetch(blob:)`.
- To see a Back gesture halfway, run `input swipe 2 1700 620 1700 2200 &` in one `adb shell` and take the screenshot in the same shell.
- Turn on gesture navigation first: `cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.gestural`.
- Start the app from its launcher icon (`monkey -p run.rove.mobile -c android.intent.category.LAUNCHER 1`). Started with `am start -n`, Back on the first screen ends the page instead of keeping it.

Up to run 15: emulator `rove_test` on allen, Android 15, WebView 124, sized with `wm size 1024x2216` at density 420 (390x844 dp). A throwaway `rove --web --port 7979` in its own `HOME` on allen is the computer; the app pairs to it through the hosted relay, with `pairing.decide` sent to the bridge to approve the phone.

- The checkout on allen needs `bun run setup` before `packages/rove-android/scripts/build-demo-web.sh`, or the build stops on `@gespenst/core/headless`.
- The emulator's animation scales are 0 by default there, which draws a progress spinner as a dot. Set the three scales to 1 for screenshots and back to 0 after.
- The stock camera app has no Cancel label; leave it with Back.
- With the keyboard open, the first Back closes the keyboard. That is the system's, not the app's.
- To show the scanner a code, start the emulator with `-camera-back virtualscene -no-snapshot-load`, put the picture on the scene's wall, and move the camera with the emulator's gRPC `setPhysicalModel`.
- allen's checkout needs `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`. The system has no Java, and Android Studio's JBR 25 is too new for Gradle.
- `pm clear run.rove.mobile` drops a paired computer from an earlier run whose relay is gone. Otherwise the app waits on Connecting.
- Force-stopping the app empties its widgets on Android 15. After installing a new build, restart the launcher before judging a widget.
