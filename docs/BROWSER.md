# Side-panel browser and previews

Open a local dev server, a file, or any web page beside your session, and send a marked-up screenshot to the agent. Works in the web client and Rove Desktop.

![Rove web client with a local dev server loaded in the side-panel Browser beside a live session](assets/clients/browser-panel.png)

## Open it

Click **Browser** at the top right of a session's chat and enter a URL, or pick a running dev server from the blank tab. **+** at the end of a block's tabs has **New web page**, which opens one in that block. On a phone, switch to **Browser** in the view switcher.

Drag a tab to reorder it (press and hold first on a touch screen), or right-click it and pick **Move left** / **Move right**. The order is kept per session. On a computer a tab can also go to another block or get one of its own ([Blocks](WEB-BLOCKS.md)).

Reload Rove, or leave the session and come back, and a tab is where you left it: the same page, scrolled to the same place, including a page that scrolls inside a box of its own. This covers files and dev servers Rove proxies ([Dev servers](BROWSER-DEV-SERVERS.md)). A page the browser does not let Rove read, such as any other website, or a dev server when Rove itself is open on that same computer, starts at its top. Rove keeps only the address and the scroll offset, in this browser. A web page's are dropped when you close its tab; for files it keeps the 50 most recent.

From a shell:

```bash
rove api panel-show --view browser --url http://localhost:3000
rove api panel-show --view files --path README.md
```

Every web window on that session opens the view. It does not steal focus.

On a phone nothing opens over what you are doing. The step in the chat becomes a button, such as **Open index.html**; tap it to see the page full screen, and Back returns to the chat. The page is also under **Browser** in the view switcher. In a group chat the button is on the bot's message.

## Import local browser logins (Rove Desktop)

In Rove Desktop, you can copy signed-in cookies from your installed browsers into Rove's embedded Chromium session (`persist:rove-browser`) so staging sites, GitHub, Vercel, or local dashboards open already signed in:

- Open **Settings → Browser** (or click the cookie button in the Browser toolbar / the prompt on a blank Browser tab).
- Check one or more detected browsers (Chrome, Arc, Brave, Microsoft Edge, Firefox, Zen, Safari, Chromium, Vivaldi, Opera, Dia, Helium), pick a profile for any multi-profile browser, and choose **All sites** or **Specific domains** to import them all in one pass.
- This is a one-time local copy: source browsers are never modified, cookie values are never written to logs or synced externally, and agents cannot trigger cookie imports over `rove api web`.
- Clear saved logins any time under **Settings → Browser → Clear embedded browser cookies** before starting fresh or re-importing.

**Platform notes:**
- **macOS (Chromium browsers):** macOS prompts to unlock that browser's Keychain entry so Rove can decrypt its cookies.
- **macOS (Safari):** requires temporary **Full Disk Access** (`System Settings → Privacy & Security → Full Disk Access`), which you can revoke immediately after importing.
- **Windows:** supports Firefox, Zen, and Chromium profiles using standard DPAPI encryption; Chrome/Edge 127+ profiles using App-Bound Encryption cannot be read by other apps.
- If a browser holds an exclusive lock on its cookie database, quit it and retry from the import wizard.

## In this section

- [Dev servers](BROWSER-DEV-SERVERS.md)
- [Pages on another computer](BROWSER-DEV-MACHINES.md)
- [Where a preview opens](BROWSER-DEV-ADDRESSES.md)
- [Mark up a page](BROWSER-MARKUP.md)
- [Preview files](BROWSER-PREVIEW.md)
- [Let an agent drive the browser](BROWSER-AGENT.md)

## See also

- [Diff review and PR checks](REVIEW.md)
- [Web client](WEB.md)
- [Desktop app](DESKTOP.md)
