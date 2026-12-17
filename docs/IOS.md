# iOS client

Rove Mobile is a thin iPhone shell around the [web client](WEB.md). Pair it with a computer once to open that computer's `rove --web` phone layout full screen, with state staying on the computer.

![Rove phone layout showing the session list on the left and a live session terminal with composer and shortcut keys on the right](assets/clients/ios-phone-list.png)

Native features in the app: QR scanner, Keychain storage for paired computers, microphone permission for hold-to-talk dictation, and a retry screen when a computer is unreachable.

## Pair and open

1. On your computer, run `rove --web` and open **Connectors → Other devices → Show code** to display a relay QR code ([Through an encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay)). You can also expose the bridge with `--preset tailscale`, `--preset cf`, `--preset relay`, or `--host <LAN address>` ([Security](WEB-SECURITY.md)).
2. In the app, scan the QR code or paste a link:

| Link | Opens |
|---|---|
| `http(s)://host[:port]/#token=…` (`open:`) | Web client directly (or sign-in page without token) |
| `https://<relay>/#code=…&token=…` (`--preset relay`) | End-to-end encrypted relay session |
| `ws(s)://host[:port]/?token=…` (`pair:`) | Web client on the same host and port |
| `rove://pair?url=<encoded link>` | Opens the app and loads the wrapped link |
| `rove://task/<id>` | Opens that session in the computer on screen (widget rows use it) |
| `rove://widget/<id>` | Opens Settings → Widgets at that mod widget, on the computer it came from |

3. Approve the phone on your computer when using the relay. The app stores the link in the iOS Keychain and reconnects on launch.

**Managing multiple computers:** pairing another computer adds it to your list (pairing the same host and port replaces its link). Tap the computer name beside `[ rove ]` (or hold two fingers on the page) to switch computers, forget one, or pair a new one.

## Widgets

Add the **Rove sessions** widget (small or medium) to see how many sessions are running, waiting on you, or failed. The medium widget lists up to three, waiting ones first; tap a row to open that session.

It shows the computer that is open in the app, as of the last time the app was open: the page reports its sessions to the app, and iOS doesn't let the app update it in the background.

**From your mods** shows what a [mod on your computer draws](MOD-WIDGETS.md): a to-do list, a countdown, anything. It comes in small, medium and a Lock Screen rectangle, and shows only what you turned on in Settings → Widgets.

## Security

**Treat a pairing URL like a password.** Anyone holding the token can read output, type into engine sessions as your user, and land or delete sessions. Rotate all tokens with `--rotate-token` if a link leaks.

Plain `http://` or `ws://` over a LAN (`--host`) sends tokens and terminal output in cleartext and disables microphone dictation. Use the encrypted relay, Tailscale (`tailscale serve`), or Cloudflare Tunnel (`--preset cf`) for remote access.

## Bridge options

Run `rove --web` on your computer (or `bun run --filter rove-bridge start` from a repo checkout for the standalone bridge). Full Tailscale and Cloudflare Access setup lives in [`packages/rove-bridge/README.md`](../packages/rove-bridge/README.md).

| Flag | Default | Effect |
|---|---|---|
| `--preset tailscale` / `cf` / `relay` | Loopback only | Expose via Tailscale, Cloudflare Access, or relay |
| `--public-host <name>` | — | Public `wss://` hostname for tunnel or `tailscale serve` |
| `--cf-team`, `--cf-aud` | `bridge/config.json` | Cloudflare Access team and application AUD |
| `--host <addr>` | `127.0.0.1` | Explicit listen address (repeatable) |
| `--port <n>` | `7878` | TCP listen port |
| `--device <name>` | Shared token | Mint a dedicated link for one device |
| `--list-devices`, `--revoke-device <name>` | — | List or revoke per-device tokens |
| `--rotate-token` | — | Revoke shared and device tokens |
| `--no-qr` | Print QR | Print the URL without a QR code |

## Limitations

- **Dictation requires HTTPS:** hold-to-talk works over the relay, Cloudflare Tunnel, or `tailscale serve`, not plain `http://` LAN links.
- **Notifications:** Web Push is not supported inside the iOS WebView shell yet.
- **External links:** links to other sites open in Safari.
- **Distribution:** TestFlight and App Store releases are not published yet; build from source below.

## Build from source

Requires Xcode and `xcodegen` (iOS 17+):

```bash
cd packages/rove-ios
xcodegen generate
xcodebuild -scheme RoveMobile -destination 'platform=iOS Simulator,name=iPhone 17 Pro' build test
```

In the Simulator (no camera), paste a link or pass `-pairLink`:

```bash
xcrun simctl launch booted run.rove.app -pairLink 'http://127.0.0.1:7878/#token=…'
```

Useful debug launch arguments: `-resetPairing` clears saved computers; `-nativeUI YES` opens the legacy native screens for UI tests. Running on a physical iPhone requires your own signing team in Xcode.

## See also

- [Web client](WEB.md)
- [Android client](ANDROID.md)
- [Machines](MACHINES.md)
