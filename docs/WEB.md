# Web client

`rove --web` runs Rove in a browser over the same daemon, sessions, and terminal tabs as the TUI. It also runs the bridge for the [iOS](IOS.md) and [Android](ANDROID.md) apps.

```bash
rove --web                 # listen on 127.0.0.1:7878 only
rove --web --port 7900     # use another port
```

It prints two links and stays running until you stop it:

```text
open: http://127.0.0.1:7878/
pair: ws://127.0.0.1:7878/?token=…
```

Open the first link on this computer (no token needed; see [Sign-in modes](#sign-in-modes)). The second link pairs a phone.

## Sessions and workspaces

- **Session rail.** Lists workspaces, sessions, and tabs with status marks (`?` waiting on you, `!` needs you, `●` unseen turn, `○` quiet, spinner while working), file/commit counts (`+N` / `−N` / `↑N`), and PR badges. Offline remote machines grey out with a hover reason.
- **Group, sort, and drag.** Set global grouping (**By workspace**, **By state**, **Latest activity**) in **Settings → Appearance → Session list**, and sort by **Latest activity**, **Newest first**, **Needs you first**, **Name**, or **Manual**. Each workspace header has its own **Group and sort** override. In **Manual** sort, drag workspaces or sessions to reorder them across all clients.
- **Menus.** Right-click a workspace, session, or tab (long-press on a phone) for **New session** (child session in that directory), close tab, rename, rename branch, pin, set status, change engine, copy ID/branch/path, land, and delete. **Continue in another engine…** sits on the first level of tab and session menus. Open menus take letter shortcuts.
- **New session.** Click `+ New session` at the bottom of the rail (or open Rove on desktop with no session selected). An empty prompt opens a plain engine or shell tab. Paste or drop images and PDFs, or paste URLs for titled link badges that expand when sent. `/?prompt=hello&repo=/path/to/repo` prefills the composer without starting anything.
- **Workspaces and folders.** Click the workspace chip to pick a saved workspace, Shift-click (or ⌘/Ctrl-click) to add more repos for a multi-repo session, or paste a GitHub URL or `owner/repo` to clone into `~/.rove/repos/` on Start. Plain folders open in place with worktrees off. Click **+ Open folder…** to browse local folders (`→`/`Tab` enter, `←` up, Enter pick).
- **Compare engines.** Toggle **Compare engines** in the engine chip to fan one prompt out to multiple engines in parallel worktrees. Open **Compare** from the rail row to inspect replies and diffs side by side, then click **Keep this one** to mark the winner and optionally archive the rest.

## Chat, side panel, and tools

- **Chat view.** Click **Chat** in the top bar to switch between the terminal and the conversation (enable **Settings → Appearance → Chat as a side column** to view both side by side). Shows Markdown turns, collapsible tool calls, inline image thumbnails, and live Claude Code turns with clickable choice cards.
- **Side panel.** Use the top-right **Files**, **Diff**, **Browser**, and **Context** buttons (or the phone view switcher):
  - **Files & Diff:** browse files, review diffs, leave line notes, watch PR checks, and run Auto-fix CI ([Diff review and PR checks](REVIEW.md)).
  - **Browser & previews:** open detected dev servers (proxied over tunnels and the relay), mark up screenshots, and preview Markdown, HTML, SVG, images, and PDFs ([Side-panel browser and previews](BROWSER.md)).
  - **Context:** inspect the active engine tab's context window by category; hovering a row highlights its bar segment.
- **Command palette & Inbox.** Press `ctrl+a` `/` (`cmd+k` on macOS Desktop) to run commands, jump to sessions, or search conversation text (2+ characters). Click `INBOX n` at the top of the rail to triage sessions needing attention (`↑`/`↓` move, Enter open and clear, `d` clear).
- **Mods.** Active mods appear as their own rows in the rail. Click **Mods** below them to toggle first-party mods (**Kanban**, **Issues**) or install from GitHub (`owner/repo`). **Installing from GitHub runs the mod's build commands without listing them first**; use `rove plugin install` or TUI **Settings → Marketplace** to inspect them first ([Plugin authoring](PLUGIN-AUTHORING.md#mods)).
- **Settings.** Press `ctrl+a` `,` and use the top search box to filter every section: **General** (language, default shell, custom worktree folder), **Connectors** (Other devices, GitHub, WeChat/Lark, E2B, Inbox), **Appearance** (themes, session list, status icons/shape, new session wave, monospace and UI fonts/sizes), **Notifications** (toasts, chime, Web Push), **Keys**, **Engines** (drag to order, custom icons), **Mods**, **Voice**, and **Auto routing**.

## Keyboard

The web client shares the TUI keymap and `~/.rove/settings/keybindings.yaml` (`j`/`k`, Enter, `n`, `/`, `r`, `d`, `ctrl+a` sequences, `F1`, `ctrl+1`…`9`, `F2`–`F5`, `F7`).

Shortcuts the browser reserves never reach the page: close a tab with `ctrl+a` `w`, open one with `+`, and close the tab normally to quit. See [Keybindings](KEYBINDINGS.md) and [web parity](web/PARITY.md).

## Dictation

**Cloud dictation and optional cleanup send your audio or transcript to the API endpoint you configure.** Local dictation keeps audio and vocabulary on your Mac and writes no audio to disk.

The mic button stays hidden until you enable dictation in **Settings → Voice**:

- **Off** (default): no mic button and no background service.
- **On this Mac**: runs Whisper large-v3 locally on Apple Silicon (needs [uv](https://docs.astral.sh/uv/) and ~3.5 GB free; ~4 GB on disk). Click **Install** to download; **Uninstall** removes the model and keeps your vocabulary.
- **Cloud**: set the base URL, model, and API key of any OpenAI-compatible `/audio/transcriptions` service (stored in `~/.rove/voice/config.json`, mode `0600`). Click **Forget** to delete it.

On desktop, tap the mic to start and stop. On a phone, hold to talk and let go to send right away, or slide up to edit first. Local dictation streams partial words while you hold; a single take caps at 60 seconds.

Rove pulls technical terms from the last 30 session messages and `~/.rove/voice/vocab.json`, and learns corrections when you edit a phone take before sending (with an **undo** toast). Edit `~/.rove/voice/config.json` to change `model`, disable `simplified` / `learn` / `phonetic`, or add a `polish` chat model for cleanup.

## Security

**By default `rove --web` listens on `127.0.0.1` only.** Expose it remotely only through a preset or tunnel.

- Tokens ride in the URL `#fragment` (never sent to servers), and cross-origin WebSocket upgrades are refused even with a valid token.
- Destructive actions (delete, land, close tab, remove worktree, delete routine) log to stderr with timestamp and device name ([Troubleshooting](TROUBLESHOOTING.md#who-deleted-my-task)).

| Flag | What it does |
|---|---|
| `--preset tailscale` / `cf` / `relay` | Expose via Tailscale, Cloudflare Access, or the relay |
| `--setup` | Check Tailscale and `cloudflared` and print setup commands |
| `--device phone` | Mint a dedicated token and link for one device |
| `--list-devices` / `--revoke-device phone` | List device tokens or revoke one |
| `--rotate-token` | Revoke shared and device tokens (keeps password) |

### Sign-in modes

Pick a mode in **Settings → About → Sign-in** (applies to new connections immediately). Token links and paired devices work in every mode.

| Mode | Browser without a token | Available on |
|---|---|---|
| `open` | Enters directly from this computer; remote needs a token | Plain loopback runs only |
| `password` | Signs in with your password | Every run |
| `token` | Must open a token link; password sign-in is off | Every run |

Plain `rove --web` starts in `open`; remote presets start in `token`. Setting a password switches either to `password`.

**Leave `open` mode if other users share this computer** or if a reverse proxy strips forwarding headers (`X-Forwarded-For`, `Host`): any local process able to reach `127.0.0.1:<port>` can drive Rove in `open` mode.

### Password login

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

### Through an encrypted relay

Reach this computer from a phone or another computer with no VPN or tunnel: open **Settings → Connectors → Other devices** and click **Show code**. Scan the QR code on a phone, or open the relay page on another computer and enter the 8-character code (valid 15 minutes).

**Nothing connects until you approve it on this computer.** Scanning or typing the code sends a request showing the device, app, OS, IP/city, and a 6-digit match code in the web UI and in the `rove --web` terminal (`y`/`N`). Click **Don't allow** to reject it. Manage paired devices and unpair them with **Forget** in **Other devices**.

A browser paired through the relay remembers multiple computers: click the computer name beside `[ rove ]` to switch computers or pair another.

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

Run `rove --web --rotate-relay` to mint a new pairing code and disconnect every relayed browser.

Hosted relay limits: 60 connections/min per IP, 8 browsers per pairing, and 2 GB relayed per pairing per UTC day. The relay cannot read content, but it can drop or delay traffic and observe sizes and timing.

The same relay carries the encrypted external inbox (`rove inbox`). See [Routines → the inbox](ROUTINES.md#let-an-outside-agent-post-to-it-the-inbox).

## Install to the home screen

Use **Share → Add to Home Screen** on iOS Safari, or **Install** on desktop and Android Chrome.

On iOS, the installed app uses separate storage from Safari, so paste the `#token=` link or enter your password once on first launch. Chrome shares your browser profile and stays signed in.

## Notifications when the page is closed

Enable **Settings → Notifications → Notify when this page is closed** for encrypted Web Push notifications when a session finishes, needs you, or fails while no Rove page is visible.

Requires `https://` (or `localhost`). On iPhone and iPad, add the page to your home screen first (iOS 16.4+).

## Limits

- The standalone `rove` binary does not include the web client; install the npm package to use `rove --web`.
- An open browser tab resizes the shared terminal to its own width, so an attached TUI may redraw at that width.
- Over the relay, a single message is capped near 700 KB (large image pastes fail) and notification chimes do not play.
- **New session from this branch** is unavailable for LayerFS sandboxed sessions.
