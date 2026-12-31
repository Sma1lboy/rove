# 0035: Local previews over the relay get an address of their own

Status: accepted (2026-12-23)

## Context

Over the relay a browser reaches the computer through one tunnel that Rove's page holds. A preview there needs an address apart from Rove's and from other previews, and that address must not see the traffic.

## Decision

- A static site, `packages/rove-preview`, answers for every name under one preview domain with the same files: an outer page and its service worker. No storage, no tunnel, no logs of its own.
- The name is a hash of the computer's public key and the number of the place (a dev server's port, see below for others), so it stays the same across visits and nobody can pick it for someone else's computer.
- Rove's page frames the outer page and gives it a `MessagePort`. The outer page takes it only with a signature over its random number, the port and the parent page's address. The computer signs the relay address it is set to use, never one a page reports.
- The outer page holds the previewed page in an inner frame at real paths. The service worker hands its requests to the outer page, which sends them over the port. Rove's page adds the grant, so the preview never sees it.
- The service worker serves a navigation only when it starts inside the same preview.
- Dev server cookies stay in the bridge. The page is told its plain ones with each answer, because `document.cookie` has to answer at once.
- Rove's hosted relay uses `*.preview.rove.run` (2026-12-24), served from a private S3 bucket through CloudFront. A self-hosted relay has no preview address until `--relay-preview-host` names one.
- With no preview address, or one that does not load, the preview does not open. It never falls back to Rove's address.
- The iPhone app draws ports in a view of its own and keeps the `/__port/` path.

## Consequences

- The preview domain must be separate from the relay's, where Rove's page lives; `--relay-preview-host` refuses one that shares the relay's.
- Changing the outer page or its message format needs a deploy, and the bridge has to keep working with the deployed one.
- A window opened by a preview has no outer page and does not load.

## Other computers and the local network (2026-12-30)

- A place is one number. Plain `http://localhost` on this computer is its port. Anything else is a 37-bit hash of the computer, the scheme and the host, times 65536, plus the port. Cookies, the preview name and the relay name all follow from that number, so two hosts on one port share none of them.
- The deployed outer page signs and hashes that number without asking what it is, so local network pages needed no deploy. It knows only `http://localhost:<port>` as a page's own whole address; for other places the script Rove puts into the page rewrites whole addresses to the page's own.
- The bridge decides what may be reached (`preview/asked.ts` for the address, `preview/reach.ts` for what it leads to). The page's own check only picks the message.
- A name is looked up and the bridge dials the address found, never the name, which could answer differently a moment later. Names of another computer's network are looked up on that computer.
- Rove's own ports are checked twice: by the address as written, and by what a name leads to.
- No certificate is checked on `https://` pages here. A server on someone's own network rarely has one that could be checked, and the same page over `http://` opens too.
- This computer's own name counts only with `http://`. It can be a public name, whose `https://` pages open by themselves.
- The iPhone app is left out: it draws every page of one port at `rove-port://localhost:<port>`, so two hosts would share their storage. It needs an app update first. For the same reason Rove's own service worker is told a page's port only for plain `http://localhost`.
- A paired computer with an older Rove refuses a local network address as "not a port on this computer". The panel then says that Rove there is too old.
- Going from one preview to another address in the same tab takes a new frame. A preview's entry page navigates once more by itself, which cancelled the way to the new address on a slow link and left the old page under it.
- A page that leads to another address tells the panel, which opens it as if it were typed. The bridge answers such a redirect with a small page that says where it leads, and the script it puts into every page reports links and scripts. Both use the line the page already has to the panel, so the deployed outer page needed no change.
- What a page says there is not trusted: only `http` and `https` addresses count, and more than ten moves in 20 seconds stop the tab.
- An older panel does not confirm that it follows. After 1.5 seconds the page then goes there by itself, as before.
- Still the browser's own way: a form that sends data to another address, `window.open`, and a script's move in the sandbox or in a browser without the Navigation API.
- There is no question before a page opens. The owner decided this on 2026-12-30: whoever is signed in has a terminal there already.

## Files behind Cloudflare, and a change of line (2026-12-30)

- A preview's pass lives as long as a line of its viewer, plus a minute. When the page changes to its direct connection the old line ends, so the page asks for its open previews again on the new one. The pass stays the same and nothing reloads.
- Every answer is `private`, and headers that speak only to a CDN are dropped. Cloudflare had kept a file by its ending and gave it to a caller without a pass.
- Cloudflare takes the range off the first request for a file it might keep, and cuts the part out itself only when it knows the length. Bun sends a streamed body without one. So a whole sound or video that comes through Cloudflare goes out from memory (up to 8 MB) or from a file held on disk, with its length. Every other sound, video or part of one up to 8 MB goes out from memory with its length as well: without it, WebKit on Linux can stop near a video's end.
- The cost: such a first request waits until the bridge has the whole file. Cloudflare gives up after about 100 seconds. Later requests carry their range and are streamed.
- Bun 1.3.14 does not end a request to the dev server when the viewer stops a download early, and reads a fast server without a pause. Bun 1.4.2 does both right. Measured with a bare `fetch` and `Bun.serve`; no way around it was found.

## A dev server that goes away (2026-12-31)

- A page's WebSocket is accepted only after the dev server has accepted it. Before, the bridge said yes first and dialed afterwards. So a page that opens a socket to see whether its server is back (Vite 6 and 7) was told yes at once and reloaded into an error. It was also told a subprotocol nobody had chosen, and messages sent early had to wait in a list of 64.
- A close code is passed on as it came. A lost connection ends without one, as it does directly, because Vite 5 and Phoenix connect again only after such an end.
- Over the relay the tunnel's own socket opens first and carries no reason when it ends. So the panel puts a random mark into the address, and the bridge starts its own two messages with it: the chosen subprotocol, and how the socket ended. The page's socket opens and ends on those. The deployed outer page and relay did not have to change; a panel from before this sends no mark and is served as before.
- A preview's name on the relay path answers no WebSocket, so a worker there cannot open one. Vite 7 looks for its server from an inline shared worker. Such a worker, made from a `blob:` address and naming `WebSocket`, runs in the page instead. Other workers that open sockets still cannot over the relay.
- "Could not reach" asks again every second (`Refresh`), only where a page was opened. Vite 5 asks over HTTP whether its server is back, takes our 502 for a yes and shows this message until the server is there.

## Sharing a site with rove.run

Browsers count `*.preview.rove.run`, `rove.run`, `docs.rove.run` and `ui.rove.run` as one site. Rove's page is on `relay.sma1lboy.me`, another site, and is not affected.

- `document.cookie` in a preview goes to the bridge. A page that goes around that can set a cookie for `.rove.run`, which the sites above and other previews then receive. Measured in Chromium on 2026-12-24.
- A preview cannot read the sites' pages, storage or host-only cookies.
- None of the three sites sets or reads a cookie or has a login, so there is nothing to take or forge today. What remains: a page made to do so can keep that one browser from opening rove.run until its cookies are cleared.

Before anything under `rove.run` gets a login or acts on a cookie:

- Move the previews or the login to another registrable domain, or first get `preview.rove.run` onto the Public Suffix List and wait until browsers ship it.
- If neither is possible, name the session cookie `__Host-…`, so no preview can set or replace it, never set a cookie with `Domain=.rove.run`, and check `Origin` on every request that changes something. `SameSite` does not stop a preview.

## Changing a page while it passes (2026-12-31)

- A page is changed piece by piece as it arrives, not collected first: a page sent in parts shows its first part at once, and one that never ends shows at all. Pieces are cut only where no tag or link is split.
- The bytes are read as Latin-1 and written back the same way. What Rove looks for is ASCII, and other characters in its script are written as `\u` escapes, so every other byte arrives as it was sent, in any character set but UTF-16, which is turned into UTF-8. A character set named only in the page's `<meta>` is repeated in the header, because Rove's script pushes that tag past the first 1024 bytes, where browsers look for it.
- An answer in `text/html` gets Rove's script when a page is opened, or when it starts like a whole page. The second half is for a page's own service worker, which stores pages with plain requests. "ok" or a list item that a script asked for stays as it is.
- Bun unpacks a compressed answer but leaves its headers, so `Content-Encoding` and the packed length are dropped.
- Uploads go up to 100 MB at a preview's own port. One over 2 MB is passed on while it arrives: held whole, 95 MB took about 300 MB of memory. The pass is checked before any of it is read, and the requests Rove answers there itself read 32 KB at most. At its own name (`--preview-host`) it stays 2 MB: that server also answers callers who are not signed in, Bun has one limit per server, and eight places there read a whole body. Each would need a limit of its own first.
