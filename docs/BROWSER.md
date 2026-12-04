# Side-panel browser and previews

Open a local dev server, a file, or any web page beside your session, and send a marked-up screenshot to the agent. Works in the web client and Rove Desktop.

## Open it

Click **Browser** in a session's top bar and enter a URL, or pick a running dev server from the blank tab. On a phone, switch to **Browser** in the view switcher.

From a shell:

```bash
rove api panel-show --view browser --url http://localhost:3000
rove api panel-show --view files --path README.md
```

Every web window on that session opens the view. It does not steal focus.

## Dev servers

Rove finds the ports your session's processes listen on. The ones that serve HTML show up as `[ open :PORT ]` in **Files** and as rows on a blank Browser tab.

When you open Rove from another device, over a tunnel or the relay, `http://localhost:<port>` still loads: Rove proxies it to the host computer, hot reload included.

- Only loopback ports are proxied.
- A port you did not open yourself asks for confirmation once.
- Over the relay, a request body or WebSocket frame is capped at 512 KB.

## Mark up a page

1. Load the page in the Browser.
2. Click the pencil button (**Mark up this page**).
3. Draw with **Pen**, **Box**, or **Text**.
4. Click **Add to chat**.

The screenshot lands in the session's prompt, unsent, so you can type a note beside it. A regular browser asks for screen-share permission first; Rove Desktop does not.

## Preview files

Open a file from **Files** to render it in the panel. `[ preview ]` / `[ source ]` switches between the rendered file and its text.

Previewed: Markdown, HTML (sandboxed, scripts off), SVG, images, PDF. Files over 5 MB are not previewed.

## Let an agent drive the browser

Rove Desktop only.

**An agent driving a tab uses your logins on that site.** Hand over a tab only when you want the agent to act there.

```bash
rove api web tab list
rove api web snap --interactive
rove api web tab handoff b-1
```

In the toolbar, the same handoff is **Hand to agent** and **Agent · Take control**. The full action list is in [Desktop app](DESKTOP.md).

## See also

- [Diff review and PR checks](REVIEW.md)
- [Web client](WEB.md)
- [Desktop app](DESKTOP.md)
