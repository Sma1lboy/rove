# Dev servers

Rove finds the ports your session's processes listen on. The ones that serve HTML show up as `[ open :PORT ]` in **Files** and as rows on a blank Browser tab.

![A remote browser requests localhost, traffic crosses the tunnel, or the relay from the iPhone app, with a 512 KB cap, the host bridge checks loopback and confirmation, and proxies HTTP and HMR to the local dev server](assets/clients/localhost-proxy.svg)

When you open Rove from another device over a tunnel, `http://localhost:<port>` still loads: Rove proxies it to the host computer, hot reload included.

Over the relay, only the iPhone app opens these pages for now. In a browser or the Android app, open them on the host computer, in Rove Desktop there, or over a tunnel. HTML files, notebooks, recordings and other sites open as before.

- Only loopback ports are proxied.
- A port you did not open yourself asks for confirmation once.
- Links, forms, and Back and Forward stay in the project the preview shows, also with several previews open. In Safari, a form sent as `text/plain` is refused with a message.
- Over the relay, a request body or WebSocket frame is capped at 512 KB.
