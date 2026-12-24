# Embed Rove in another page

Show `rove --web` in an `<iframe>` on a site of yours, such as an internal dashboard. Browsers refuse until you name that site.

![With --frame-ancestors https://app.example.com, that site shows Rove inside its page, and any other site is refused by the browser](assets/clients/web-embed.svg)

**A listed site can trick you into clicking a page that runs commands on your computer.** List only an origin you trust and where nobody else can publish.

```bash
rove --web --public-host rove.example.com --frame-ancestors https://app.example.com
```

Then put this in the page:

```html
<iframe src="https://rove.example.com/" allow="clipboard-read; clipboard-write; microphone"></iframe>
```

The `allow` attribute is for copying and voice input. **Never put a token link in `src`**: that site would then hold the token.

## Allow a site for good

Put the list in `<ROVE_HOME>/.rove/bridge/config.json` and restart `rove --web`. The flag replaces this list.

```json
{ "frameAncestors": ["https://app.example.com"] }
```

Each entry is one exact `https://` origin, with no wildcard or path. `http://` works only for `localhost` and `127.0.0.1`. Repeat the flag for more sites.

## Sign in

Sign in once inside the frame, even if you already did in a tab. It survives a reload.

In [`open` mode](WEB-SECURITY.md#sign-in-modes) there is no sign-in: on the computer running `rove --web`, a listed site that frames its `localhost` address shows Rove already signed in. Switch to `password` or `token` first.

## What does not work in a frame

Browser notifications, widget cards and HTML previews. Open Rove in its own tab for those. The relay's page cannot be embedded at all.

## See also

- [Sign-in and remote access](WEB-SECURITY.md)
