# Sign-in and remote access

**By default `rove --web` listens on `127.0.0.1` only.** Expose it remotely only through a preset or tunnel.

![Trust boundaries for rove --web: local loopback, Tailscale or Cloudflare Access, and the E2E encrypted relay with match-code approval all pass through rove-bridge token, Origin, lockout, and audit gates before reaching daemon.sock or pty.sock](assets/clients/web-security-boundary.svg)

- Tokens ride in the URL `#fragment` (never sent to servers), and cross-origin WebSocket upgrades are refused even with a valid token.
- Destructive actions (delete, land, close tab, remove worktree, delete routine) log to stderr with timestamp and device name ([Troubleshooting](TROUBLESHOOTING-SESSIONS.md#who-deleted-my-task)).

| Flag | What it does |
|---|---|
| `--preset tailscale` / `cf` / `relay` | Expose via Tailscale, Cloudflare Access, or the relay |
| `--setup` | Check Tailscale and `cloudflared` and print setup commands |
| `--device phone` | Mint a dedicated token and link for one device |
| `--list-devices` / `--revoke-device phone` | List device tokens or revoke one |
| `--rotate-token` | Revoke shared and device tokens (keeps password) |
| `--frame-ancestors <origin>` | Let one site [embed Rove](#embed-rove-in-another-page) in an iframe (repeatable) |

## Sign-in modes

Pick a mode in **Settings → About → Sign-in** (applies to new connections immediately). Token links and paired devices work in every mode.

| Mode | Browser without a token | Available on |
|---|---|---|
| `open` | Enters directly from this computer; remote needs a token | Plain loopback runs only |
| `password` | Signs in with your password | Every run |
| `token` | Must open a token link; password sign-in is off | Every run |

Plain `rove --web` starts in `open`; remote presets start in `token`. Setting a password switches either to `password`.

**Leave `open` mode if other users share this computer** or if a reverse proxy strips forwarding headers (`X-Forwarded-For`, `Host`): any local process able to reach `127.0.0.1:<port>` can drive Rove in `open` mode.

## Password login

Set a password in **Settings → About → Sign-in** or from a terminal:

```bash
rove --web --set-password     # prompts twice, nothing echoed
rove --web --clear-password   # remove password
rove --web --unlock           # clear a lockout
```

Signing in mints a per-browser device token (`web-login-<date>-<time>`). Revoke it with `--revoke-device` or **Settings → About → Sign out**.

Lockouts persist across restarts: 5 wrong passwords from one IP lock that IP for 15 minutes; 20 wrong passwords in 24 hours lock password login globally until you run `--unlock` or `--set-password`.

Behind a plain `cloudflared` tunnel without Access, pass `--public-host`:

```bash
cloudflared tunnel --url http://127.0.0.1:7878
rove --web --public-host rove.example.com
```

## Embed Rove in another page

Browsers refuse to show Rove in an `<iframe>` until you name the site that may do it, with a flag you can repeat:

```bash
rove --web --public-host rove.example.com --frame-ancestors https://app.example.com
```

or in `<ROVE_HOME>/.rove/bridge/config.json`, which the flag replaces. Restart `rove --web` after changing it.

```json
{ "frameAncestors": ["https://app.example.com"] }
```

**A listed site can put a page that runs commands on your computer inside its own, and trick you into clicking it.** List only an origin you trust and where nobody else can publish: on a domain many people share, anyone's page there can embed Rove. Each entry is one exact `https://` origin with no wildcard or path; `http://` works only for `localhost` and `127.0.0.1`.

```html
<iframe src="https://rove.example.com/" allow="clipboard-read; clipboard-write; microphone"></iframe>
```

- **Sign-in:** Chrome keeps an embedded page's storage apart, so sign in once inside the frame even if you already did in a tab. It survives a reload and a bridge restart. The site around it cannot read the token. Never put a token link in `src`: that site would then hold the token.
- **`open` mode has no sign-in to ask for.** On the computer running `rove --web`, a listed site that frames its `localhost` address shows Rove already signed in. Switch to `password` or `token` first.
- **What does not work in the frame:** browser notifications, widget cards and HTML previews. Open Rove in its own tab for those. Copying and voice input need the `allow` attribute above.
- The list covers the page this computer serves, not the relay's page, which no site can embed.

## Through an encrypted relay

![A phone scans or enters the 8-character code through the end-to-end encrypted relay, then waits until the host approves the 6-digit match code or rejects it](assets/clients/relay-pairing.svg)

Reach this computer from a phone or another computer with no VPN or tunnel: open **Connectors → Other devices** and click **Show code**. Scan the QR code on a phone, or open the relay page on another computer and enter the 8-character code (valid 15 minutes).

**Nothing connects until you approve it on this computer.** Scanning or typing the code sends a request showing the device, app, OS, IP/city, and a 6-digit match code in the web UI and in the `rove --web` terminal (`y`/`N`). Click **Don't allow** to reject it. Manage paired devices and unpair them with **Forget** in **Other devices**.

A browser paired through the relay remembers multiple computers: click the computer name beside `[ rove ]` to switch computers or pair another.

The page a computer serves for itself (`rove --web` opened locally, and Rove Desktop) keeps the computers it paired with in `<ROVE_HOME>/.rove/bridge/computers.json` (mode 600), with the credential each one issued. They are listed under the same computer name beside `[ rove ]`. **Open** shows that computer through the relay: in a new tab in a browser, in the same window in Rove Desktop. **Forget** removes it from the file.

A [guest link](SHARING.md#guest-links) uses the same relay with its own room and a credential that can only read one session's conversation and ask you a question. It pairs no device and needs no approval, so treat the link as the access.

Traffic is end-to-end encrypted (`relay-e2e/v1`) through `https://relay.sma1lboy.me`. Keep `rove --web` running at login with no terminal open:

```bash
rove --web --install     # launchd agent (macOS) or systemd user unit (Linux)
rove --web --stop        # stop until next login
rove --web --start       # start again
rove --web --uninstall   # stop and remove the service
```

Each `ROVE_HOME_DIR` gets its own service, logged to `<home>/.rove/bridge/web.log`.

Self-host the relay on Cloudflare Workers:

```bash
git clone https://github.com/nanami-0713/relay-kit && cd relay-kit/workers/relay
rove --web --relay-shell public
printf '\n[assets]\ndirectory = "public"\n' >> wrangler.toml
npx wrangler login && npx wrangler deploy
rove --web --preset relay --relay-server https://your-worker.your-account.workers.dev
```

`--relay-shell` writes the page, its icons, the frames that widget cards and HTML previews run in, and a `_headers` file with their security headers. A host other than Cloudflare needs those headers set by hand. After a Rove update that changes the page, run `--relay-shell` and `wrangler deploy` again.

Run `rove --web --rotate-relay` to mint a new pairing code and disconnect every relayed browser.

Hosted relay limits: 60 connections/min per IP, 8 browsers per pairing, and 2 GB relayed per pairing per UTC day. Recordings may use half of that; when all of it is used, the relay disconnects every browser until 00:00 UTC. The relay cannot read content, but it can drop or delay traffic and observe sizes and timing.

The same relay carries the encrypted external inbox (`rove inbox`). See [Routines → the inbox](ROUTINES-INBOX.md).
