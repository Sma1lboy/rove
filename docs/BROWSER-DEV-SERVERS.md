# Dev servers

Open the dev server your agent started, beside its session. It works from another device too, hot reload included.

![A remote browser requests localhost, traffic crosses the tunnel, or the relay with a 512 KB cap, the host bridge checks the address, and proxies HTTP and HMR to the local dev server](assets/clients/localhost-proxy.svg)

Rove finds the ports your session listens on. Click **Open :PORT** in **Files**, or the port on a blank **Browser** tab. You can also type `http://localhost:5173` there, or run:

```bash
rove api panel-show --view browser --url http://localhost:5173
```

On a phone, tap a `localhost` link in a terminal to open it here.

It opens at once, also when an agent or a link brought it up. An app with a sign-in keeps you signed in, unless it loads from a second local port and Rove itself is open at `127.0.0.1`; open Rove at `localhost` for those.

## Other addresses on your network

Type `192.168.1.20:8080` or `nas.local` in the address bar. The page comes through the computer that runs the session, so it opens from anywhere you can open Rove.

- Private IPv4 addresses, names that end in `.local`, and the computer's own name work. Public `http://` pages and `169.254.*` do not.
- `https://` pages with a self-signed certificate open too. Rove does not check their certificate.
- A link or redirect to another address or port here or to a public `https://` page takes the tab along, address bar included. An address Rove would refuse if you typed it is named, with a link to open it outside.
- Only you can open these pages, not people you [share a session](SHARING.md) with.
- In the iPhone app only `http://localhost` pages open this way.

## From your phone or another computer

`localhost` still means the computer that runs the session. Rove carries the page to you, and gives each preview [an address of its own](BROWSER-DEV-ADDRESSES.md) where it can.

A session whose files are on a second computer opens [that computer's pages](BROWSER-DEV-MACHINES.md).

## When something does not load

| What you see | Why |
|---|---|
| The page loads, its API calls fail | It asks another local port directly. Have the dev server forward them |
| A large upload fails | One request is capped at 512 KB over the relay (a WebSocket message too), 2 MB behind your own domain, 100 MB otherwise |
| Logins do not stick, parts are missing | The page opened [in a sandbox](BROWSER-DEV-ADDRESSES.md) |
| A form is refused in Safari | It is sent as `text/plain` |

Opening these pages through the relay in the Android app is not tested.

## See also

- [Mark up a page](BROWSER-MARKUP.md): send a marked screenshot to the agent
- [Side-panel browser](BROWSER.md)
