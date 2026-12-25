# 0035: Local previews over the relay get an address of their own

Status: accepted (2026-12-23)

## Context

Over the relay a browser reaches the computer through one tunnel that Rove's page holds. A preview there needs an address apart from Rove's and from other previews, and that address must not see the traffic.

## Decision

- A static site, `packages/rove-preview`, answers for every name under one preview domain with the same files: an outer page and its service worker. No storage, no tunnel, no logs of its own.
- The name is a hash of the computer's public key and the dev server's port, so it stays the same across visits and nobody can pick it for someone else's computer.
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

## Sharing a site with rove.run

Browsers count `*.preview.rove.run`, `rove.run`, `docs.rove.run` and `ui.rove.run` as one site. Rove's page is on `relay.sma1lboy.me`, another site, and is not affected.

- `document.cookie` in a preview goes to the bridge. A page that goes around that can set a cookie for `.rove.run`, which the sites above and other previews then receive. Measured in Chromium on 2026-12-24.
- A preview cannot read the sites' pages, storage or host-only cookies.
- None of the three sites sets or reads a cookie or has a login, so there is nothing to take or forge today. What remains: a page made to do so can keep that one browser from opening rove.run until its cookies are cleared.

Before anything under `rove.run` gets a login or acts on a cookie:

- Move the previews or the login to another registrable domain, or first get `preview.rove.run` onto the Public Suffix List and wait until browsers ship it.
- If neither is possible, name the session cookie `__Host-…`, so no preview can set or replace it, never set a cookie with `Domain=.rove.run`, and check `Origin` on every request that changes something. `SameSite` does not stop a preview.
