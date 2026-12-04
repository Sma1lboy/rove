# Side-panel browser and previews

Inspect local dev servers, render worktree files, mark up screenshots for your agent, and hand logged-in tabs back and forth without leaving your session. Available in the web client and Rove Desktop.

## Open the browser or a file preview

Click **Browser** in the top bar of a session to open the side panel, then enter a URL such as `http://localhost:3000` or pick a running dev server from the blank tab. On a phone, switch to **Browser** in the session's view switcher.

From an agent or a shell, open a URL or a worktree file directly in any connected web or desktop window viewing that session:

```bash
rove api panel-show --view browser --url http://localhost:3000
rove api panel-show --view files --path README.md
```

`panel-show` remembers the view per session without stealing focus or switching sessions.

## Local dev servers and remote localhost proxy

When processes inside a session listen on TCP ports, Rove discovers them automatically (`rove api ports`) and keeps ports whose `/` responds with HTML. Each server appears as **`[ open :PORT ]`** in the **Files** view and as a row on any blank Browser tab.

When you open Rove from another device over a tunnel (`--preset tailscale`, `--preset cf`, `--public-host`) or through the encrypted relay, the Browser panel proxies `http://localhost:<port>` requests back to the host computer through the bridge.

| Detail | Behavior |
|---|---|
| Scope | Loopback only (`127.0.0.1` and `::1`); Rove's own bridge ports are blocked |
| Approval | Ports clicked in Files, typed in the address bar, or confirmed once are remembered per host in browser storage; unapproved ports pushed externally ask for one-click confirmation first |
| Routing and sockets | A Service Worker routes root-relative SPA paths (`/api/*`, `/assets/*`) and SSE streams over the tunnel; an injected shim forwards WebSockets (including `vite-hmr`) |
| Cookies | `HttpOnly` cookies persist per device in `<home>/.rove/bridge/local-proxy-cookies.json` (owner-only, cleared when the device is revoked) |
| Relay limits | Requires a browser with Service Worker support; request bodies and single WebSocket frames are capped at 512 KB over the relay |

## Mark up a page for your agent

Use page markup when pointing at a visual bug is faster than describing it in words.

1. Load the page in the side-panel Browser.
2. Click the pencil button (**Mark up this page**) in the Browser toolbar.
3. Draw on the page with **Pen**, **Box**, or **Text** (click **Undo** to remove the last mark).
4. Click **Add to chat**.

Rove renders the page with your marks as `browser-<host>.png` and drops it into the active session's engine prompt (not submitted, so you can type a note beside it). Rove Desktop captures the native browser view directly with no screen-share prompt. Standard browsers use `getDisplayMedia` and crop to the Browser panel; the pencil button is hidden on browsers without screen capture support.

## File and artifact previews

Opening a previewable file from the **Files** tree or via `rove api panel-show --view files --path <file>` renders it inside the side panel with a **`[ preview ]`** / **`[ source ]`** toggle at the top.

| Extension | Rendered as |
|---|---|
| `.md`, `.markdown` | Formatted Markdown |
| `.html`, `.htm` | Sandboxed iframe (`sandbox=""`, CSP `default-src 'none'; img-src data:; style-src 'unsafe-inline'`) |
| `.svg` | Inline image (`image/svg+xml`) |
| `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp` | Image preview |
| `.pdf` | Embedded PDF viewer with an open-in-new-tab link |

Files are read through `rove api worktree-file`, confined to the session's worktree, and capped at **5 MB**. Larger or non-previewable files fall back to the text viewer or display a size error.

## Desktop native browser and agent handoff

**`rove api web` runs JavaScript and authenticated HTTP requests inside your persistent desktop browser session (`persist:rove-browser`).** That partition keeps logins and cookies across restarts (separate from Rove's bridge session). Only hand a logged-in tab to an agent when you want that agent to inspect or interact with that site.

Inside Rove Desktop, the side-panel Browser upgrades from an `<iframe>` to a native Electron `WebContentsView`: sites that send `X-Frame-Options` or `CSP frame-ancestors` load normally, and Back/Forward drive real Chromium history. Agents in the same workspace can drive it over the owner-only IPC socket (`~/.rove/desktop-browser.sock`, or `ROVE_DESKTOP_BROWSER_SOCKET_PATH`):

```bash
rove api web tab list
rove api web snap --interactive
rove api web tab handoff b-1
```

| Action | What it does |
|---|---|
| `tab list\|new\|close\|focus\|handoff` | Manage browser tabs and pass ownership between human and agent |
| `nav --url URL \| --go back\|forward\|reload` | Navigate or step through Chromium history |
| `snap [--interactive] [--root @eN] [--max-nodes N]` | Return a compact accessibility snapshot with `@eN` element refs (default 250 nodes, max 1000) |
| `batch --steps JSON \| --steps-file PATH` | Run a sequence of `nav`, `click`, `fill`, `type`, `press`, `select`, `check`, `hover`, `focus`, `scroll`, `wait`, `eval`, or `snap` steps |
| `eval --expr JS` | Evaluate JavaScript in the live page (awaits Promises by default) |
| `fetch --url URL [--method VERB]` | Make an HTTP request using the tab's live session cookies |
| `handoff [--owner human\|agent] [--reason TEXT]` | Transfer control of a tab; in the toolbar, click **Hand to agent** or **Agent · Take control** |

`rove api web` returns `DESKTOP_UNAVAILABLE` when Rove Desktop is not running. In browser-only `rove --web` mode, the side panel uses a standard `<iframe>` and frame probe.

## See also

- [Desktop app](DESKTOP.md) for Electron security posture and native browser details.
- [Web client](WEB.md) for the side panel, Chat view, and encrypted relay setup.
- [Diff review and PR checks](REVIEW.md) for reviewing code changes and PR status in the side panel.
- [rove api](API.md) for full flag references on `web`, `panel-show`, `ports`, and `worktree-file`.
