# Android client

Rove for Android is a thin shell around the [web client](WEB.md), matching the [iOS client](IOS.md). Pair it with a computer once to open that computer's `rove --web` phone layout full screen in an Android WebView, with all state staying on the computer.

![Rove phone layout showing an active session terminal on the left and the mobile Diff view on the right](assets/clients/android-phone-session.png)

Native features in the app: QR scanner, pairing by typed code, Android Keystore-encrypted computer list, Home screen widgets, notifications for sessions that need you, the microphone for hold-to-talk dictation, the camera and photo picker for attachments, pasting pictures, PDFs drawn in Files, saved downloads, a menu on held pictures and links, a Back gesture the page follows, an offline demo, and a retry screen when a computer is unreachable.

## Pair and open

1. On your computer, run `rove --web` and open **Connectors → Other devices → Show code** to display a relay QR code ([Through an encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay)). You can also use `--preset tailscale`, `--preset cf`, `--preset relay`, or `--host <LAN address>` ([Security](WEB-SECURITY.md)).
2. In the app, scan the QR code, tap **Enter a pairing code** and type the eight characters shown beside it, paste a link, or open a `rove://pair?url=…` deep link:

| Link | Opens |
|---|---|
| `http(s)://host[:port]/#token=…` (`open:`) | Web client directly (or sign-in page without token) |
| `https://<relay>/#code=…&token=…` (`--preset relay`) | End-to-end encrypted relay session |
| `ws(s)://host[:port]/?token=…` (`pair:`) | Web client on the same host and port |
| `rove://pair?url=<encoded link>` | Opens the app and loads the wrapped link |

3. Approve the phone on your computer when using the relay. The app stores paired links encrypted in Android Keystore and reconnects on launch.

- **Switch computers:** tap the computer name beside `[ rove ]` (or hold two fingers on the page) to switch computers, forget one, or pair another.
- **Demo mode:** tap **Try a demo** on the pairing screen to explore an offline bundled build without a computer.

**Treat a pairing URL like a password.** Anyone holding it can read output, type into engine sessions, and delete sessions. Rotate leaked tokens with `rove --web --rotate-token`.

## Home screen widgets

Touch and hold the Home screen → **Widgets** → **Rove**:

- **Sessions** shows how many sessions need you, failed or are running, and which ones. Tap one to open it.
- **From your mods** (and **From your mods, two lines** for compact two-line slots) shows what a mod on your computer draws. Turn it on first in the app under Settings → Widgets ([Widgets](MOD-WIDGETS.md#put-it-on-your-android-phone)).

Widgets get new data while the app is open, then keep the last content with its sync time.

## Limitations

- **Microphone:** only the paired computer's page can use it.
- **Notifications:** a session that waits, fails or finishes notifies for about a minute after you leave Rove, and for about five minutes after you lock the phone with Rove on screen. Android and WebView stop the page after that, and Web Push is not supported inside the app yet. Allow them when Android asks, and choose which sessions notify under Settings → Notifications.
- **Downloads:** saved to Downloads from Android 10 on; before that they open the share sheet.
- **Password-protected PDFs** open in another app, not in Rove.

## Build

Requires JDK 17, Node/npm, Bun, Android SDK platform 36, and build-tools 35.0.0:

```bash
cd packages/rove-android
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk
./scripts/verify.sh
```

`verify.sh` builds the offline demo assets (`./scripts/build-demo-web.sh`), compiles the debug APK at `app/build/outputs/apk/debug/app-debug.apk`, and runs lint, socket, and screenshot tests.

Install and launch on a connected device or emulator:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n run.rove.mobile/.MainActivity
```

Pass `--ez native_ui true` in debug builds to launch the legacy native Compose screens.

## Release build

The app targets `targetSdk` 36. Version values live in `packages/rove-android/gradle.properties` (`rove.versionName` and `rove.versionCode`; override with `-Prove.versionCode=<n>` for Play uploads).

Provide four environment variables (or Gradle properties) to sign release builds (keep the keystore outside the checkout):

| Variable | Value |
|---|---|
| `ROVE_ANDROID_KEYSTORE` | Path to upload keystore (`.jks`) |
| `ROVE_ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ROVE_ANDROID_KEY_ALIAS` | Key alias |
| `ROVE_ANDROID_KEY_PASSWORD` | Key password |

Build the Play App Bundle (`.aab`) and sideload APK (`.apk`):

```bash
./gradlew :app:bundleRelease    # app/build/outputs/bundle/release/app-release.aab
./gradlew :app:assembleRelease  # app/build/outputs/apk/release/app-release.apk
```

Without signing variables, both tasks produce unsigned artifacts. Manual CI workflow runs with `ANDROID_KEYSTORE_*` repository secrets sign both outputs, upload the `.aab` artifact, and publish a GitHub prerelease APK.

## See also

- [Web client](WEB.md)
- [iOS client](IOS.md)
- [Machines](MACHINES.md)
