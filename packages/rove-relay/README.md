# rove-relay

Rove's hosted relay for `rove --web`: a phone opens Settings → Connectors → Phone's QR code and reaches the computer through it, end-to-end encrypted (docs/WEB.md, "Through an encrypted relay").

`src/index.ts` is relay-kit's Worker (https://github.com/nanami-0713/relay-kit, MIT, `LICENSE-relay-kit`) plus the limits a shared relay needs. It serves `rove-web/dist/relay`: the loader page, every file in `rove-web/public` (icons, manifest, service worker, and the sandboxed frames for widget cards and HTML previews), and `_headers`, which gives each frame the same policy the bridge sends (`relayHeadersFile` in `packages/rove-bridge/src/transport/web-static.ts`).

Cloudflare answers `/widget-frame.html` with a 307 to `/widget-frame`, so `_headers` names both paths. A bridge older than the relay ignores the extra files; a client newer than the relay shows a line where a frame is missing. To undo a deploy, run `bunx --package wrangler@4 wrangler rollback`. Before deploying, check the frames against a local copy:

```bash
bun run build && bunx --package wrangler@4 wrangler dev --local --port 8799
ROVE_FRAMES_FROM=http://127.0.0.1:8799 bun ../rove-harness/e2e/widget-sandbox.ts
ROVE_FRAMES_FROM=http://127.0.0.1:8799 bun ../rove-harness/e2e/artifact-sandbox.ts
```

A deploy reaches every released bridge at once: a new requirement must not apply to a bridge that never opted in, and the relay goes out before the bridge that needs it. A new 404 path sends `Cache-Control: no-store`, or Cloudflare can keep it cached for hours.

Deploy after `bun --filter rove-web build`:

```bash
bun run deploy
```

It goes to `relay.sma1lboy.me` (`wrangler.toml`). The bridge's default lives in one constant, `DEFAULT_RELAY_SERVER` in `packages/rove-bridge/src/cli-args.ts`. Wrangler needs a login that may edit Workers and the zone's DNS; a `CLOUDFLARE_API_TOKEN` in the environment wins over `wrangler login`, so unset it if that token is narrower.

Recordings play through the relay by way of `sw.js` and `sw-media.js`, two of the static files, so that needs a deploy but no Worker change. Old bridges, old pages and old relays keep working in any mix; `bun --filter rove-harness e2e:media-relay --old <checkout>` checks it. After a rollback, players go back to **Load and play** the next time a page loads. A page that was open during a deploy streams the next recording it shows.

`src/inbox.ts` is Rove's own: the Relay Inbox (`/in/<id>` for senders, `/inbox-agent` for the bridge; docs/ROUTINES.md, "the inbox"). It adds two Durable Object classes (`InboxRoom`, `InboxGuard`, migration `v2`). Test it with `bun run test`; try it end to end with `bunx --package wrangler@4 wrangler dev --local` (needs a `public/index.html`) and `rove inbox token add … --server http://127.0.0.1:8787`.
