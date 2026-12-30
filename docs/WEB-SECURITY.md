# Sign-in and remote access

**By default `rove --web` listens on `127.0.0.1` only.** Expose it remotely only through a preset or tunnel.

![Trust boundaries for rove --web: local loopback, Tailscale or Cloudflare Access, and the E2E encrypted relay with match-code approval all pass through rove-bridge token, Origin, lockout, and audit gates before reaching daemon.sock or pty.sock](assets/clients/web-security-boundary.svg)

- Tokens ride in the URL `#fragment` (never sent to servers), and cross-origin WebSocket upgrades are refused even with a valid token.
- Destructive actions (delete, land, close tab, remove worktree, delete routine) log to stderr with timestamp and device name ([Troubleshooting](TROUBLESHOOTING-SESSIONS.md#who-deleted-my-session)).

| Flag | What it does |
|---|---|
| `--preset tailscale` / `cf` / `relay` | Expose via Tailscale, Cloudflare Access, or the relay |
| `--setup` | Check Tailscale and `cloudflared` and print setup commands |
| `--device phone` | Mint a dedicated token and link for one device |
| `--list-devices` / `--revoke-device phone` | List device tokens or revoke one |
| `--rotate-token` | Revoke shared and device tokens (keeps password) |
| `--frame-ancestors <origin>` | Let one site [embed Rove](WEB-EMBED.md) in an iframe (repeatable) |
| `--preview-host <pattern>` | Give each previewed dev server [a name of its own](BROWSER-DEV-ADDRESSES.md) on your domain |
| `--relay-preview-host <pattern>` | The same [over a relay of your own](BROWSER-DEV-ADDRESSES.md#preview-names-over-the-relay) |

## Sign-in modes

Pick a mode in **Settings → About → Sign-in** (applies to new connections immediately). Token links and paired devices work in every mode.

| Mode | Browser without a token | Available on |
|---|---|---|
| **None** (`open`) | Enters directly from this computer; remote needs a token | Plain loopback runs only |
| **Password** (`password`) | Signs in with your password | Every run |
| **Token link** (`token`) | Must open a token link; password sign-in is off | Every run |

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

## Direct connection

When you open Rove on your own domain, the page connects straight to the computer if both are on the same network or VPN (such as Tailscale) and that is clearly faster. Otherwise, or when that connection ends, it uses the domain. **Settings → About** shows which way is in use.

- It needs a signed-in browser. Guest and participant links, the relay, Rove's phone apps and pages opened at a local address do not use it.
- Signing out or revoking a device ends its direct connection at once.
- The computer opens a UDP port only while a signed-in page is connecting or connected.
- Pictures and previews still go through the domain.

Turn it off with **Settings → About → Connect directly when possible**. It starts off where the system would ask for permission: on Windows, and on a Mac when Rove runs as a login service or from Rove Desktop, or when the firewall is on and has not allowed Rove.

## Pages on this computer and its network

A signed-in browser can open web pages of this computer, and of its local network, in the [Browser panel](BROWSER-DEV-SERVERS.md) without a further question. **Whoever has your sign-in can reach the web pages of your router, NAS and other devices.** Someone with your sign-in could already do so from a terminal in Rove.

| Address | Through Rove |
|---|---|
| `localhost`, `10.*`, `172.16.*`–`172.31.*`, `192.168.*`, names ending in `.local`, this computer's own name | Opens |
| Rove's own ports, however the address is written | Refused |
| Public addresses, `169.254.*` (cloud metadata), IPv6 | Refused |

- People with a [guest](SHARING-WATCH.md) or [participant](SHARING-TOGETHER.md) link cannot open any of these.
- A name is looked up, checked, and then reached at the address found, so it cannot switch to another one after the check. Rove never follows a redirect itself: the panel opens the new address under the same rules as one you type, or names it.
- Rove does not check the certificate of an `https://` page on your network.
- For a session on another computer the same limits hold there, except that Rove's own port on that computer is not blocked.

## Through an encrypted relay

![A phone scans or enters the 8-character code through the end-to-end encrypted relay, then waits until the host approves the 6-digit match code or rejects it](assets/clients/relay-pairing.svg)

Reach this computer from a phone or another computer with no VPN or tunnel: open **Connectors → Other devices** and click **Show code**. Scan the QR code on a phone, or open the relay page on another computer and enter the 8-character code (valid 15 minutes).

**Nothing connects until you approve it on this computer.** Scanning or typing the code sends a request showing the device, app, OS, IP/city, and a 6-digit match code in the web UI and in the `rove --web` terminal (`y`/`N`). Click **Don't allow** to reject it. Manage paired devices and unpair them with **Forget** in **Other devices**.

A browser paired through the relay remembers multiple computers: click the computer name beside `[ rove ]` to switch computers or pair another.

The page a computer serves for itself (`rove --web` opened locally, and Rove Desktop) keeps the computers it paired with in `<ROVE_HOME>/.rove/bridge/computers.json` (mode 600), with the credential each one issued. They are listed under the same computer name beside `[ rove ]`. **Open** shows that computer through the relay: in a new tab in a browser, in the same window in Rove Desktop. **Forget** removes it from the file.

A [guest link](SHARING-WATCH.md) or [trusted participant link](SHARING-TOGETHER.md) uses the same relay with its own isolated room and a credential scoped strictly to one session (read + Inbox-gated ask for guests; read + attributed prompt send/queue for explicitly invited participants, with no terminal, approval, or other-session access). Neither pairs a device, so treat the link as the access and revoke it when done.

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
