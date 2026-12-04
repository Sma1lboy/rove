# Dev servers

Rove finds the ports your session's processes listen on. The ones that serve HTML show up as `[ open :PORT ]` in **Files** and as rows on a blank Browser tab.

![A remote browser requests localhost, traffic crosses the tunnel or relay with a 512 KB cap, the host bridge checks loopback and confirmation, and proxies HTTP and HMR to the local dev server](assets/clients/localhost-proxy.svg)

When you open Rove from another device, over a tunnel or the relay, `http://localhost:<port>` still loads: Rove proxies it to the host computer, hot reload included.

- Only loopback ports are proxied.
- A port you did not open yourself asks for confirmation once.
- Over the relay, a request body or WebSocket frame is capped at 512 KB.
