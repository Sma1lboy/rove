# Dev servers

Open the dev server your agent started, beside its session. It works from another device too, hot reload included.

![A remote browser requests localhost, traffic crosses the tunnel, or the relay with a 512 KB cap, the host bridge checks loopback and confirmation, and proxies HTTP and HMR to the local dev server](assets/clients/localhost-proxy.svg)

Rove finds the ports your session listens on. Click **Open :PORT** in **Files**, or the port on a blank **Browser** tab. You can also type `http://localhost:5173` there, or run:

```bash
rove api panel-show --view browser --url http://localhost:5173
```

On a phone, tap a `localhost` link in a terminal to open it here.

- A port you did not open yourself asks for confirmation once.
- Only ports on `localhost` are opened, not other addresses on your network.

## From your phone or another computer

`localhost` still means the computer that runs the session. Rove carries the page to you, and gives each preview [an address of its own](BROWSER-DEV-ADDRESSES.md) where it can.

A session whose files are on a second computer opens [that computer's pages](BROWSER-DEV-MACHINES.md).

## When something does not load

| What you see | Why |
|---|---|
| The page loads, its API calls fail | It asks another local port directly. Have the dev server forward them |
| A large upload fails over the relay | One request or WebSocket message is capped at 512 KB |
| Logins do not stick, parts are missing | The page opened [in a sandbox](BROWSER-DEV-ADDRESSES.md) |
| A form is refused in Safari | It is sent as `text/plain` |

Opening these pages through the relay in the Android app is not tested.

## See also

- [Mark up a page](BROWSER-MARKUP.md): send a marked screenshot to the agent
- [Side-panel browser](BROWSER.md)
