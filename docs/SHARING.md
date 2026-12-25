# Sharing with people who don't use Rove

Show a session's work to someone with only a browser in two ways: a published **page** from an agent, or a 24-hour **guest link** to watch one session live. In both, anything an outside reader writes stops in your Inbox until you click **Send to the session**.

![Published HTML pages and guest live links let outside browser readers view work and write notes or questions, which stop in the Owner Inbox until a human clicks Send to the session](assets/clients/sharing-flow.svg)

**Anyone with a page or guest link can open it without signing in.** Treat the link itself as access.

## Pages

Publish one self-contained HTML file (at most 4 MB, with inline CSS, scripts, and images) to get a shareable link:

```bash
rove api page-publish --file report.html --title "Q3 report"
```

- **Rounds on one link.** Publishing the same file from the same session again creates round 2, 3, and so on behind the same URL. Readers switch rounds in the top bar.
- **Reader notes go to Inbox.** Readers annotate the page with pen, box, and pin tools with no account. Rove checks each page once a minute for 3 days after its last publish or note and raises an Inbox decision on that session (**Send to the session** or **Dismiss**). Each decision shows up to 400 characters.
- **Pages lapse.** With the default settings of artifact-share, a page that nobody opens for a day is gone. Every visit starts the day again, and publishing the page again brings it back under the same link. If you changed the lifetime on your server, that one counts.
- Rove cannot take a published page down yet.
- List published pages with `rove api page-list [--task-id ID]`.

### Setting up the page server

Rove does not host pages. Deploy an [artifact-share](https://github.com/Sma1lboy/artifact-share) Cloudflare Worker, add it to `~/.config/rove/state.json`, and run `rove daemon restart`:

```json
{
  "pages.server": "https://pages.example.com",
  "pages.token": "your-publish-token"
}
```

`ROVE_PAGES_TOKEN` in the daemon environment overrides `pages.token`. Without `pages.server`, `page-publish` fails with `PAGES_NOT_CONFIGURED`.

## Guest links

Let someone watch one session's conversation live without seeing anything else on your computer.

1. Make sure `rove --web` is running on your computer.
2. In the web or desktop client, right-click a session → **More** → **Share with a guest** → **Create link**.
3. Copy the link right away. Rove shows it only once.

- **What a guest sees:** the session title, computer name, and live conversation (or terminal tail when Rove cannot read the engine's history). No files, diffs, other sessions, settings, or attached images.
- **What a guest can send:** a question up to 400 characters (at most 5 pending at a time). It arrives in your Inbox across TUI, web, iOS, and Android; **Send to the session** pastes it marked as from a guest, **Dismiss** drops it.
- **Ending access:** links expire after 24 hours, when you click **Stop sharing** (in any web or desktop client on that computer), when you create a new link, or when the session is archived or deleted.

Guest links travel through the [encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay) in an isolated room and survive a `rove --web` restart. The TUI has no menu item to create guest links yet.

## See also

- [Sign-in and remote access](WEB-SECURITY.md)
- [Web client](WEB.md)
- [API drive verbs](API-DRIVE.md)
