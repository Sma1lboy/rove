# Android client

Rove for Android (`packages/rove-android`) is a thin shell around the [web client](WEB.md), matching the [iOS client](IOS.md): pair it with a computer once, and it opens that computer's `rove --web` page full screen in an Android WebView. What you see and can do is the web client's phone layout (`narrow`), so task rows, terminals, diffs and settings match a browser with nothing native drawn on top. The computer stays the only place state lives.

Native in the app: the QR scanner, the list of paired computers (encrypted with Android Keystore), the microphone permission hold-to-talk needs (`RECORD_AUDIO`), file download sharing, Android back navigation, an offline demo bundle, and a retry screen for a computer that does not answer. Everything else is the page.

## Pair and open

1. On the computer run `rove --web` and open Settings → Connectors → Phone in its page: **Show QR code** pairs through Rove's hosted relay, with nothing else to set up ([WEB.md](WEB.md#through-an-encrypted-relay)). Other ways in: `--preset tailscale`, `--preset cf`, `--preset relay`, or `--host <LAN address>` ([WEB.md](WEB.md#security)).
2. In the app, scan the QR code, paste a link, or open a `rove://pair?url=…` deep link. Any link the bridge prints works:

   | Link | Opens |
   | --- | --- |
   | `http(s)://host[:port]/#token=…` (`open:`) | that page, as is; a bare address with no token signs in in the page (password, or `open` mode) |
   | `https://<relay>/#code=…&token=…` (`--preset relay`) | the relay's loader page built into the app (`assets/demo-web/relay-shell.html`), shown at that address, so the relay only carries the encrypted tunnel; a retry after a failed connect fetches the relay's own copy |
   | `ws(s)://host[:port]/?token=…[&preset=…]` (`pair:`) | `http(s)://host[:port]/#token=…` on the same host |
   | `rove://pair?url=<percent-encoded link>` | the wrapped link; opens the app from another app |

3. The app keeps the paired links encrypted in Android Keystore-backed preferences and loads the active one on every launch. The page keeps its own storage (`localStorage` and cookies) across launches as well.

Pairing a second computer adds it to the list; pairing the same host and port again replaces its link. Computers paired through a relay share its address, so each one's pairing code keeps them apart. The list names each computer as its bridge does (the page sends `host:<name>` once connected). The session list shows the computer beside the `[ rove ]` wordmark: tap it (or hold two fingers on the page) for the list of computers, where you open another, forget one, or pair a new one. A computer that does not answer shows a native retry screen with copyable details and the same list. A phone paired with the earlier native Compose app keeps its computer automatically.

Links to another site open in the system browser. Hold-to-talk asks for `RECORD_AUDIO` once and grants microphone capture only to the paired origin. File downloads from the page (`<a download>`, `blob:` exports, and HTTP downloads) open Android's share sheet via `FileProvider`. Android Back steps back in the page's history first and leaves the app at the root. Notifications are not wired up in the shell yet: the page's Web Push needs an installed PWA, which a WebView is not, and the shell does not open a second native socket.

**try a demo** on the pairing screen opens a bundled offline `rove-web` build (`assets/demo-web/demo.html`, built by `./scripts/build-demo-web.sh`) served locally with network loads blocked, so Play review works without a computer. If those assets were not built before assembling, the button falls back to the bundled native Compose demo.

The earlier native Compose task screens stay in the source, unused, behind a debug-only intent extra: `adb shell am start -n run.rove.mobile/.MainActivity --ez native_ui true`. Their unit tests and Paparazzi snapshots still run in `./scripts/verify.sh`. The protocol contract and legacy sections below describe those screens and the shared bridge protocol.

## Build

Requirements: JDK 17, Node/npm, Bun (for `./scripts/build-demo-web.sh`), Android SDK platform 36, build-tools 35.0.0. Use the committed Gradle wrapper.

```sh
cd packages/rove-android
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk
./scripts/verify.sh
```

On macOS, `/usr/libexec/java_home -v 17` locates an installed JDK. On allen, use its installed JDK and SDK paths. Do not copy local signing keys or bridge credentials into the checkout.

`./scripts/build-demo-web.sh` builds the offline `rove-web` demo and `relay-shell.html` into the gitignored `app/src/main/assets/demo-web/` directory (`verify.sh` runs it automatically when `bun` and `../rove-web/node_modules` are present). The build also reads the iOS demo fixture and bundles the npm-locked terminal assets for the legacy screens. Output: `app/build/outputs/apk/debug/app-debug.apk`.

## Release build

Play requires `targetSdk` 36 or higher for new apps and updates; the build targets 36.

The version lives in `packages/rove-android/gradle.properties` as `rove.versionName` and `rove.versionCode`. Pass `-Prove.versionCode=<n>` to override the code; Play rejects a bundle whose code is not higher than the last upload.

Release signing reads four environment variables, or Gradle properties of the same name:

| Variable | Value |
| --- | --- |
| `ROVE_ANDROID_KEYSTORE` | Path to the upload keystore (`.jks`) |
| `ROVE_ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ROVE_ANDROID_KEY_ALIAS` | Key alias |
| `ROVE_ANDROID_KEY_PASSWORD` | Key password |

With all four set, `./gradlew :app:bundleRelease` writes a signed `app/build/outputs/bundle/release/app-release.aab` and `./gradlew :app:assembleRelease` writes a signed `app/build/outputs/apk/release/app-release.apk`. Without them both tasks write unsigned outputs, which is enough to check that the release build compiles. Keep the keystore outside the checkout. With Play App Signing, this key is only the upload key, and Google holds the key that signs what users install.

In CI, dispatch the Android workflow by hand. With the repository secrets `ANDROID_KEYSTORE_BASE64` (the `.jks` file, base64-encoded), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` set, it signs both the bundle and the release APK using the run number as the version code, uploads the `.aab` as a workflow artifact (upload that file to Play Console yourself; CI never publishes to Play), and publishes a GitHub prerelease tagged `android-v<versionName>-<run_number>` (`--prerelease`, `--latest=false`) with `rove-android-<versionName>-<run_number>.apk` attached for direct sideload installation. Without the secrets (forks or PRs), nothing is published and the unsigned build still passes.

Play Console answers (app access, permissions, Data safety, cleartext traffic) are drafted in `packages/rove-android/docs/PLAY_NOTES.md`.

## Run on allen

Hermes prepares allen's emulator and access to a development Mac bridge. No emulator name or host address is assumed.

1. List configured devices with `emulator -list-avds`, then start the selected device with `emulator -avd <name>`.
2. Run `adb devices` and wait for the device to finish booting.
3. Install with `adb install -r app/build/outputs/apk/debug/app-debug.apk`.
4. Launch with `adb shell am start -n run.rove.mobile/.MainActivity`.
5. Tap **try a demo**. Check the pairing page, task list, task detail, terminal and diff before connecting a Mac.

Run the bridge on the Mac using the commands in [the bridge README](../packages/rove-bridge/README.md). Use a named sandbox for mutations. On allen, the emulator's `10.0.2.2` means **allen**, not the remote Mac. Use a reachable Tailscale address, a Cloudflare tunnel, or an explicitly prepared tunnel from allen to the Mac. The app must not guess or substitute the address in the pairing URL.

Paste or scan the bridge's URL. For Cloudflare, enter both `CF-Access-Client-Id` and `CF-Access-Client-Secret`. Tap **connect**. The app strips the token and preset before connecting and sends the token only in the bearer header.

## Protocol contract

Request: `{"id":1,"op":"tasks.list","args":{}}`.
Reply: `{"id":1,"ok":true,"result":{...}}`, or `{"id":1,"ok":false,"error":{"code":"...","message":"..."}}`.
Push: `{"event":"tasks","data":{...}}`.

| Operation | Android behavior |
| --- | --- |
| `hello` | Require protocol 1 before showing connected |
| `tasks.subscribe`, `tasks.list` | Initial snapshot, live updates, manual refresh; `gates` rides along |
| `gate.answer` | Answer sheet for a `decision_needed` Inbox row: option buttons (recommended marked), optional note. The row is never dismissed by tapping; an answered gate whose engine is away opens its task instead |
| `engines.list`, `repos.list` | Use server names and IDs in creation forms. **Pending [#1998](https://github.com/Sma1lboy/rove/pull/1998):** an engine's `icon` (SVG path data) is drawn before each task title in brand colours, the row's ink where a path has no `fill`; an engine without one gets a ring |
| `task.tabs`, `tab.new` | List tabs and create a shell tab, or an engine tab with or without a first prompt; `latest: true` opens on the engine the project used last (the TUI's ctrl+t). A reply naming a child task opens that task |
| `term.attach` | Receive stream ID and base64 replay; only attach existing sessions. An optional `leafId` attaches a split pane of the tab (clients that never split can ignore `task.tabs`' `split`) |
| `term.data`, `term.exit` pushes | Decode bytes in xterm; stop input after exit |
| `term.size` push (optional) | Another client resized the PTY to `{cols, rows}`. A client that attaches without a size sizes its xterm to it |
| `term.input`, `term.resize`, `term.detach` | Send text, resize within bridge bounds, detach on screen exit |
| `tasks` push, `tabStatus` | A tab the daemon reads as `needs-input` puts 1-4 first in the key row, sent as keys rather than pasted |
| `term.ack`, `term.reset` push (optional) | Attach with `acks: true`, then send `term.ack {stream, chars}` for the base64 chars xterm has parsed. Past ~1 MB unacked the bridge stops sending output; once everything is acked it pushes `term.reset {stream, replay}`: reset xterm and write the replay. Keeps Ctrl+C on a flood instant. Clients that never send `acks` get output as before |
| `diff.files`, `diff.file` | Preserve the bridge's `branch` or `working` scope; a `working` entry with `committed` also lists under `branch` |
| `task.create`, `task.land`, `task.delete` | Use bridge guards; never send force-delete. Land and remove use two-step dialogs, from task detail or the row menu. The row menu offers land on a task with a branch and remove on any row |
| `task.rename`, `task.setBranch`, `task.pin`, `task.setStatus`, `task.archive` | Long-press a task row. Archive retries with `force` only after the `TASK_BUSY` confirmation; archived tasks sit in a fold at the end of the list. **Pending [#2213](https://github.com/Sma1lboy/rove/pull/2213):** a task with children asks first: promote them one level (`promote: true`) or archive them too; a forced retry keeps the choice |
| `tab.new` from a row | Long-press a task row: new conversation (`kind: engine`, `latest: true`, opens the child task the reply names) or new shell, with no form and no first prompt |
| `task.syncBase` | Long-press a task row: merges the base into the worktree with no confirm; conflicts and a dirty worktree name their files. Not offered for a task on another machine |
| `task.setEngine`, `task.moveToProject`, `task.get` | Long-press a task row: change engine (local rows), move to another of this Mac's projects (local, top-level, single-repo rows; the checkout stays), and copy the id, branch or worktree path. The path comes from `task.get` |
| `project.move` | **Pending [#2213](https://github.com/Sma1lboy/rove/pull/2213):** a project header's `···` moves the whole project up, down or to the top, beside this Mac's neighbouring project in the list (`target`, `side`). Move to project lists `repos.list`, since a project has no main row |
| `task.spawn` with `shell` | **Pending [#2214](https://github.com/Sma1lboy/rove/pull/2214):** New task's `shell` tile opens a terminal in a new worktree with no engine; an optional one-line first command goes as `type` |
| `prefs.get`, `prefs.set` | Settings → About: release channel (`latest`, `next`, `nightly`) and update notice on or off, stored on the Mac as `updateChannel` and `updateNotify`. A failed save reverts the choice. A bridge without `prefs.get` hides both controls |
| `attention.dismissRoutine` | A failed routine in the Inbox clears by its automation id, on open or dismiss. The header offers next-pending; the attention section's ack all dismisses every row except decisions, stopping at the first failure, then refreshes |
| `engines.settings`, `engines.hooks.install`, `engines.hooks.uninstall`, `skill.install` | **Pending [#1996](https://github.com/Sma1lboy/rove/pull/1996):** Settings → Engines: engine integrations counts hooks over engines whose CLI the Mac found, with install missing and remove all; Rove agent skill counts the engines that take it, with install. Each write confirms first; a `skill.install` reply with an `error` shows it in the sheet |
| `output.read` with `tab` and `source: terminal` | Inbox reply: a local tab's row opens its last 12 screen rows, refreshed every 2 s, and a one-line reply through `tab.send`. A tab at a menu offers the tab instead; an exited tab shows the rows only. The terminal `tail` arrives as a list of rows |
| `tab.rename`, `tab.close` | Long-press a tab in the strip. Close asks first |
| `term.revive` | A tab whose session ended shows reopen in its banner, then attaches again |
| `update.check` | Settings → About: check for updates through the Mac, sending the selected channel when `prefs.get` loaded one; otherwise the Mac checks its own channel. The app opens the release and offers Update now when one is available |
| `update.run`, `update.status`, `update.restart` | Settings → About: Update now (after a confirm) runs `rove update` on the Mac and polls its status each second; once installed, Restart Rove moves the daemon and bridge onto it and the app reconnects. A run another client started is followed, not repeated |
| `task.fixChecks` | Long-press a task row whose PR checks are red: the bridge sends the agent the failing logs |
| `sessions.search` | Search page: 2+ characters, debounced; a hit opens its task and tab. A bridge without the op shows the error line |
| `task.landPreflight` | Read before the land dialog: a refusal shows instead of it, otherwise the dialog names the target and commit count. Skipped for a task on another machine; a bridge without the op gets the plain dialog |
| `tab.send` | Composer on an engine tab sends without `queue: true`. The engine handles input during a turn; Rove holds no messages and shows no cancelable queue chips. Keeps the text when refused. An attachment in the input line, a shell tab, or a bridge without the op uses `term.input` |

The six task groups are `waiting-on-you`, `landing`, `ready-for-review`, `working`, `idle`, `unknown`. As in iOS's default attention sort, pinned tasks float first, then group and server rank; ties keep server order. Unknown additive fields are ignored and future groups display as unknown.

The demo resolver consumes the iOS fixture directly. Reconnects never replay user mutations. The app fails pending requests on disconnect, then re-subscribes and reattaches after a new `hello`. HTTP 401 and 403 require re-pairing.

## Tests and screenshots

`./scripts/verify.sh` builds the APK and runs Android Lint, domain/protocol tests, MockWebServer integration tests, and Paparazzi Compose screenshot comparisons. The socket tests perform real localhost upgrades, check bearer authentication, close sockets during requests, observe reconnects, and test authorization failure and explicit disconnect.

CI runs the same script in `.github/workflows/android.yml` on pushes to `main` and others' PRs that touch the package, then builds an unsigned release bundle. Running the script locally or on allen is still the check before pushing.

Screenshot baselines live under `packages/rove-android/app/src/test/snapshots/images/`. Regenerate with `./gradlew :app:recordPaparazziDebug`; inspect the resulting images before accepting them. These are Compose render tests, not emulator or real bridge evidence.

The search baseline is external to keep its implementation diff free of binaries. Gradle restores it from a commit-pinned URL and verifies SHA-256 before tests run, including direct Paparazzi invocations. After recording and inspecting an intentional search change, publish the new baseline and update the URL and checksum in `prepareSearchSnapshot` in `app/build.gradle.kts`. The downloaded file is gitignored.

### Emulator screenshots on allen

Every UI change also needs real emulator frames. Paparazzi does not run WebView, the IME or rotation. Push the branch first, because allen's script builds from GitHub:

```sh
git push origin feat/android-client
ssh allen '/bin/zsh -lc "~/bin/rove_android_shots.sh feat/android-client 40"'
scp -r allen:~/ci/shots/android/<sha> /tmp/android-shots/
```

The script builds the APK and runs the unit tests. It opens demo mode and taps through every screen breadth-first, in light and dark mode. Where a screen has a text field, it takes an extra frame with the keyboard up. It then takes a few landscape frames and collects the crash log. Results go to `index.json`.

Debug builds leave out `FLAG_SECURE`. With it set, every screencap comes back black. Release builds keep it.

Known gaps:

- `index.json` is written only after the landscape pass, so an interrupted run leaves none.
- A full 40-screen run can take more than an hour, because every screen is reached by relaunching the app and replaying taps. Run it with `nohup`.
- It does not detect black frames.
- The landscape pass locks rotation with `wm user-rotation lock 1` and unlocks it in a `finally`; boot also unlocks it, in case an earlier run was killed. `settings put system user_rotation` is not enough on API 35, because launching an activity resets it. The crawler warns if any `landscape/` frame comes out portrait.
- It never sees screens that need a live bridge: real pairing errors, the reconnect banner, a terminal that has exited, and confirmed land/delete.
- It skips land and delete on purpose.
- The crash log can hold `uiautomator`'s own crash (`registerUiTestAutomationService` NPE). That is the crawler, not the app; check the process before blaming the APK.

## Terminal key row

The key row matches iOS `KeyRow`. It has the same keys in the same order: `esc enter ↑ ↓ tab shift+tab ctrl ← → ctrl+c`, a divider, then `interrupt`, `continue` and `yes`. It sits above the composer and shows `done` while the keyboard is up. `ctrl` is sticky as on iOS: one tap arms it, the next typed letter becomes its control byte, any other key disarms it, and a second tap turns it off. Query replies that xterm.js emits (DA1/DA2, DECRQM, OSC colour) are dropped before they reach the PTY or use up a pending ctrl (iOS `QueryReplyFilter`).

## Live bridge check on allen

Run against the Mac's real Cloudflare bridge, pairing from `~/ci/rove-android-pair.json` on allen. Mutations went only to throwaway tasks in `/tmp/rove-android-live/repo`. Their engine was a script that logs every byte its PTY receives, so key checks compare the bytes that arrived. Frames are in `docs/assets/reviews/android-live/`.

Passed:

- **Pairing.** Deep link with the Cloudflare headers connects. A wrong CF secret or a wrong token shows "pairing refused" and does not retry. Pairing survives a forced process kill. **Forget pairing** returns to the pairing screen after a relaunch. No token or CF credential appears in plaintext in the app's data directory.
- **Terminal input.** Typed text and hardware Enter arrive. Key-row bytes: `esc` `\x1b`, `enter` `\r`, arrows `\x1b[A/B/C/D`, `tab` `\t`, `shift+tab` `\x1b[Z`, `ctrl+c` `\x03`. Ctrl+c gives `\x03`, ctrl+dx gives `\x04x`, ctrl then esc gives `\x1b` followed by a plain `a`, and ctrl twice gives a plain `b`. The `continue`/`yes` chips send the text, then `\r`. A one-line composer message is sent as typed. A multi-line message goes as one bracketed paste, then `\r`. `done` hides the keyboard. `interrupt` shows the daemon's answer.
- **Output.** Replay plus live output on attach. Tab switching replays each tab's own history, and input reaches only the selected tab. In airplane mode the screen shows "disconnected · input paused" and input is dropped; when the network returns the app reattaches and input flows again. PTYs stay alive after the app detaches.
- **Tasks.** Create a task and a tab from the app. As on iOS, a tab needs a first message. The real diff shows the file list and the file. Both delete confirmations can be cancelled; a clean delete removes the task, and a dirty one shows `DIRTY_WORKTREE` with the file names.
- **Notifications.** **settings → notifications** asks for permission. After a denial it offers **open android settings**, and the tile clears on return. With the app in the foreground, working → idle posts "finished working". With the toggle off, nothing is posted.
- **Rotation.** The open screen survives rotation. The terminal, key row and composer work in landscape.

Not passed or not automatable:

- **Landscape typing straight into the terminal.** xterm's textarea has focus and the IME reports shown, but neither IME text nor raw key events reach the page on the emulator. The key row and composer work in landscape. Needs a real device to tell an emulator artifact from an app bug.
- **Background notifications.** Android freezes the backgrounded process within seconds, so nothing arrives until the app is reopened. This is expected without FCM or a foreground service.
- **Needs a real device:** QR scanning, camera denial, IME composition (pinyin; `adb input text` sends ASCII only), and the direct path (the emulator cannot reach the Mac's loopback bridge).
- **Not run:** Fit vs Watch against the desktop, alternate screen and scrollback, and split Unicode bytes beyond the CJK/emoji banner rendering correctly.

This draft does not change desktop shortcuts. Publishing this page through the docs site's sync list is deferred because this task is restricted to the Android package and this document.
