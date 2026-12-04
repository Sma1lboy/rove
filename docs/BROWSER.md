# Side-panel browser and previews

Open a local dev server, a file, or any web page beside your session, and send a marked-up screenshot to the agent. Works in the web client and Rove Desktop.

![Rove web client with a local dev server loaded in the side-panel Browser beside a live session](assets/clients/browser-panel.png)

## Open it

Click **Browser** in a session's top bar and enter a URL, or pick a running dev server from the blank tab. On a phone, switch to **Browser** in the view switcher.

From a shell:

```bash
rove api panel-show --view browser --url http://localhost:3000
rove api panel-show --view files --path README.md
```

Every web window on that session opens the view. It does not steal focus.

## In this section

- [Dev servers](BROWSER-DEV-SERVERS.md)
- [Mark up a page](BROWSER-MARKUP.md)
- [Preview files](BROWSER-PREVIEW.md)
- [Let an agent drive the browser](BROWSER-AGENT.md)

## See also

- [Diff review and PR checks](REVIEW.md)
- [Web client](WEB.md)
- [Desktop app](DESKTOP.md)
