# rove-preview

Gives each `localhost` page opened over the relay an address of its own: `https://<label>.<preview domain>`. The label comes from the computer's public key and the dev server's port.

- `public/__rove/index.html` and `outer.js`: the frame Rove opens. It takes a connection only from a page that proves, with that computer's signature, that it is the relay page the computer is set to use.
- `public/__rove/sw.js`: sends the previewed page's requests through that connection. The Worker never sees them.

Run it on this computer with `bunx wrangler@4 dev --local`. `bun --filter rove-harness e2e:preview-relay` walks it. `wrangler.toml` routes `*.shenyuanmc.com`, which Rove's hosted relay uses. For a relay of your own, change the route to a domain that is not shared with Rove or the relay, add a proxied wildcard DNS record there, deploy, and pass `--relay-preview-host`.
