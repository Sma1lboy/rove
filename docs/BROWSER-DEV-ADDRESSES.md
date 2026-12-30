# Where a preview opens

Rove opens each dev server at an address of its own, apart from Rove and from other previews. Which address depends on how you opened Rove.

![Where a preview of localhost:5173 opens depending on how you opened Rove: its own port, its own name on your domain, its own relay name, or a limited sandbox](assets/clients/preview-addresses.svg)

| You open Rove at | Set up |
|---|---|
| A name or IPv4 address, `http://` | Allow ports 27800–28799 in the firewall |
| Rove's relay | Nothing |
| Your own domain, `https://` | [A preview name](#preview-names-for-your-own-domain) |
| Your own relay | [A preview name](#preview-names-over-the-relay) |
| The iPhone app | Nothing. Preview only pages you trust |

**On your own domain without a preview name, a page opens in a sandbox:** browser storage does not work there and other parts may be missing. On your own relay without one, it does not open.

Rove listens on 27800–28799 only while a preview is open, and answers only browsers it let in.

## Preview names for your own domain

```sh
rove --web --public-host rove.example.com --preview-host 'preview-*.example.com'
```

Point `*.example.com` in DNS and in your tunnel at the same place as Rove. The `*` becomes the port: `preview-5173.example.com`. For another address on your network it also gets a short code: `preview-8080-6lzp0oi.example.com`.

- The preview name must sit next to or under Rove's own name, or browsers drop its cookie.
- Use a real domain. Safari drops the cookie on endings such as `.test`.
- With Cloudflare Access, cover the wildcard name with the same application.
- Do not add a Cloudflare Cache Rule for these names. Rove marks preview files as private; a rule that overrides this gives them to anyone who has the address.

`previewHost` in `~/.rove/bridge/config.json` does the same as the flag.

## Preview names over the relay

Rove's own relay needs no setup. If the panel says the address did not load, allow `*.preview.rove.run` on that network.

For your own relay, deploy [`packages/rove-preview`](../packages/rove-preview/README.md) as a Cloudflare Worker, on a domain that holds neither Rove nor the relay. Then:

```sh
rove --web --preset relay --relay-server https://relay.example.com --relay-preview-host '*.previews.example'
```

`relayPreviewHost` in the same config file does the same.

## Good to know

- **Each address and port is on its own.** `192.168.1.20:8080` and `nas.local:8080` share no logins or storage, even when they are the same computer. Neither do `http` and `https`.
- **Cookies** a dev server sets stay on the computer that runs Rove.
- **Service workers** work where the preview has its own `https://` or `localhost` address, but not over the relay or at a plain `http://` name. Rove removes them once Rove has been closed for more than a minute.
- **Over the relay**, the browser must allow storage and service workers for the preview address. Pages a preview opens in a new window do not load.
- **IPv6:** Rove opened at an IPv6 address cannot open previews.

## See also

- [Dev servers](BROWSER-DEV-SERVERS.md)
- [Sign-in and remote access](WEB-SECURITY.md)
