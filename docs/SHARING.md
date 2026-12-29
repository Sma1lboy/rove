# Sharing with people who don't use Rove

Show a session's work to someone who has only a browser.

![Published HTML pages and guest live links let outside browser readers view work and write notes or questions, which stop in the Owner Inbox until a human clicks Send to the session](assets/clients/sharing-flow.svg)

| You want them to | Use |
|---|---|
| Read a finished report and leave notes | A [page](#pages) |
| Follow a session live | A [Watch link](SHARING-WATCH.md) |
| Write to the agent with you | A [Work together link](SHARING-TOGETHER.md) |

**Anyone with a link can open it without signing in.** Treat the link itself as access.

## Pages

A page is one HTML file an agent made, published at a link you can send. It needs [your own page server](#setting-up-the-page-server) first.

```bash
rove api page-publish --file report.html --title "Q3 report"
```

- **The file** holds its own CSS, scripts and images, up to 4 MB.
- **Publish again** from the same session and the same link shows round 2. Readers switch rounds in the top bar.
- **Readers' notes** arrive in your Inbox. Choose **Send to the session** or **Dismiss**. Rove looks for notes for 3 days after the last publish or note.
- **A page nobody opens for a day is gone.** Publish it again to bring it back at the same link.
- Rove cannot take a page down yet. `rove api page-list` lists yours.

### Setting up the page server

Rove does not host pages. Deploy an [artifact-share](https://github.com/Sma1lboy/artifact-share) Cloudflare Worker, add it to `~/.config/rove/state.json`, and run `rove daemon restart`:

```json
{
  "pages.server": "https://pages.example.com",
  "pages.token": "your-publish-token"
}
```

`ROVE_PAGES_TOKEN` in the daemon's environment wins over `pages.token`.

## See also

- [Share a space](SPACES-SHARE.md)
- [Share a project document](WEB-DOCS-SHARE.md)
- [Sign-in and remote access](WEB-SECURITY.md)
