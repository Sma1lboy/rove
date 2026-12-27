# Dev servers

Rove finds the ports your session's processes listen on. The ones that serve HTML show up as **Open :PORT** in **Files** and as rows on a blank Browser tab.

![A remote browser requests localhost, traffic crosses the tunnel, or the relay with a 512 KB cap, the host bridge checks loopback and confirmation, and proxies HTTP and HMR to the local dev server](assets/clients/localhost-proxy.svg)

When you open Rove from another device over a tunnel, `http://localhost:<port>` still loads: Rove proxies it to the host computer, hot reload included.

On a phone, tapping a `localhost` or `0.0.0.0` link in a terminal opens it in Rove's Browser. On a desktop the link opens in a new browser tab.

Over Rove's relay these pages open too, each at an address of its own; with a relay of your own, [set that address first](#preview-names-over-the-relay). The browser needs service workers and must allow storage for the preview address. Not tested in the Android app.

- Only loopback ports are proxied.
- A port you did not open yourself asks for confirmation once.
- Links, forms, and Back and Forward stay in the project the preview shows, also with several previews open. In Safari, a form sent as `text/plain` is refused with a message.
- A page that asks another local port by its full address, such as `http://localhost:3000`, can't reach it when Rove is open at an `https://` address: Safari blocks the request and Chrome asks for permission first. Have the front end's dev server forward those requests to the back end.
- Over the relay, a request body or WebSocket frame is capped at 512 KB.

## Pages on another computer

`localhost` in the Browser panel is the computer the session's files are on. For a session on [another computer](MACHINES.md), or one whose [agent is here and files are there](MACHINES-WORKSPACE.md), the panel opens that computer's port and shows its name beside the address. You don't choose it. `rove api panel-show --view browser --url http://localhost:5173` run by a session over there opens the page here, in that session's panel only.

- **How it travels:** each connection goes through the SSH connection Rove already has to that computer (`ssh -W`), to `127.0.0.1` or `::1` there and nowhere else. The other computer opens no network port and needs no newer Rove. From a phone over the relay it goes phone, your computer, other computer.
- **Kept apart:** the same port on two computers has two addresses, so cookies, storage and the confirmation for a port are not shared. With your own preview names, the other computer's page is at `preview-5173-<code>.example.com`.
- **When it stops answering:** the panel says which computer it is and whether it is not connected, nothing listens on the port, or its SSH refuses to forward ports (`AllowTcpForwarding no`). It checks again every two seconds and opens the page when it can. If the page was already open, it stays under a note.
- **Paired through the relay:** a computer you [paired](MACHINES-RELAY.md) works the same, through the encrypted relay connection. Rove on it must be new enough, and it must allow `terminals` ([Limit what other machines may do](MACHINES-INBOUND.md)). Its pages count toward the relay's 2 GiB a day.
- **Not yet:** E2B sandboxes; the panel says so. `https://localhost` pages there don't open either.
- **Rove Desktop** shows these pages in a web frame, without its own browser's tools. `rove api web` there still opens the `localhost` of the computer Rove Desktop runs on.
- **From a Windows computer** to another one, every connection signs in over SSH again, so pages with many files open slowly. This direction is not tested.

## Where a preview runs

Where Rove can, it opens each preview at an address of its own, apart from Rove and from other previews.

| You open Rove at | A preview opens at |
| --- | --- |
| `http://<name or IPv4 address>:<port>` | The same host on a port from 27800 to 28799. A dev port keeps the port it got |
| `https://rove.example.com` with `--preview-host 'preview-*.example.com'` | `https://preview-5173.example.com` |
| `https://rove.example.com` alone | Rove's address, in a sandbox. Browser storage doesn't work there, a local page embedded in another local page stays empty, and other parts may be missing; the panel says so. Add a preview name to lift that, or open Rove at `http://localhost:<Rove's port>` when you are at that computer |
| Rove's relay | `https://<32 characters>.preview.rove.run`, one name per computer and dev port |
| Your own relay, with `--relay-preview-host '*.previews.example'` | `https://<32 characters>.previews.example` |
| Your own relay alone | It doesn't open; the panel says where to open the page instead |
| The iPhone app | The app's own view. Preview only pages you trust |

- **Firewall:** allow incoming connections to 27800–28799 on the computer that runs Rove. Rove listens there only while a preview is open, on the addresses Rove itself listens on, and answers only a browser that Rove let in. It stops a minute after the last Rove page leaves, and at once when you sign that device out.
- **Cookies:** what a dev server sets stays on the computer that runs Rove. The page still reads its plain cookies through `document.cookie`.
- **Service workers:** a page can install its own where the preview has its own `https://` or `localhost` address, but not at a plain `http://` name or IP address, over the relay, in the sandbox or in the iPhone app. It survives reloads. When the preview opens again more than a minute after the last Rove page closed, or after Rove restarted, Rove unregisters it first; storage and cookies stay. If you switch projects on a port while Rove is open, close its pages for a minute or unregister the worker in the browser's developer tools.
- **Over the relay:** a page a preview opens in a new window does not load, and there is no **Open in a new tab**. The browser has to allow storage for the preview name.
- **IPv6:** a page opened at an IPv6 address cannot open previews. Use the computer's name or IPv4 address.

### Preview names for your own domain

```sh
rove --web --public-host rove.example.com --preview-host 'preview-*.example.com'
```

Point the wildcard name (`*.example.com` in DNS and in the tunnel's ingress) at the same tunnel as Rove; the `*` becomes the dev server's port. The preview name must sit next to or under Rove's own name, or browsers drop its cookie. Safari also drops it on a made-up ending such as `.test`; use a real domain. With Cloudflare Access, cover the wildcard name with the same application. `previewHost` in `~/.rove/bridge/config.json` does the same as the flag. Other names under the wildcard get a 404 from Rove.

### Preview names over the relay

Over Rove's relay there is nothing to set up. If the panel says the preview address did not load, allow `*.preview.rove.run` on that network. With a relay of your own:

```sh
rove --web --preset relay --relay-server https://relay.example.com --relay-preview-host '*.previews.example'
```

The names are served by [`packages/rove-preview`](../packages/rove-preview/README.md). It holds a few static files, the same for every name, and never sees a page: requests and WebSockets travel through Rove's encrypted relay connection. For your own relay, deploy it as a Cloudflare Worker on a domain that holds neither Rove nor the relay. `relayPreviewHost` in `~/.rove/bridge/config.json` does the same as the flag.
