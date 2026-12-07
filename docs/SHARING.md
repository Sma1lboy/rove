# Sharing with people who don't use Rove

Two ways to show a session's work to someone with only a browser: a **page** the agent publishes, and a **guest link** to watch one session live. In both, anything the outside person writes stops in your Inbox, and the agent sees it only after you click **Send to the session**.

![Published HTML pages and guest live links let outside browser readers view work and write notes or questions, which stop in the Owner Inbox until a human clicks Send to the session](assets/clients/sharing-flow.svg)

## Pages

An agent publishes one self-contained HTML file and gets back a link to send:

```bash
rove api page-publish --file report.html --title "Q3 report"
# { "page": { "url": "https://pages.example.com/s/q3-report-5f0c…", "round": 1, … } }
```

- **The link stays the same.** Publishing the same file from the same session again is round 2, 3, … behind that link. Readers switch rounds in the bar at the top of the page.
- **Readers leave notes** on the page with the pen, box and pin tools, with no account.
- **Notes come to your Inbox.** Rove checks each page once a minute for 3 days after its last publish or note. New notes show up as a decision on the session that published the page: **Send to the session** pastes them into that session, **Dismiss** drops them. Each decision shows the full text that would be sent, at most 400 characters, so many or long notes arrive as several decisions and a single note longer than that is cut.
- `rove api page-list [--task-id ID]` lists what was published.

The file must carry its own CSS, scripts and images, and be at most 4 MB.

### Setting up the page server

Rove does not host pages. It publishes to an [artifact-share](https://github.com/Sma1lboy/artifact-share) server that you deploy (one Cloudflare Worker). Point Rove at it in `~/.config/rove/state.json`, then run `rove daemon restart`:

```json
{
  "pages.server": "https://pages.example.com",
  "pages.token": "the server's PUBLISH_TOKEN"
}
```

`ROVE_PAGES_TOKEN` in the daemon's environment overrides `pages.token`. Without `pages.server`, `page-publish` fails with `PAGES_NOT_CONFIGURED`.

**Anyone who has a page's link can read it and leave notes.** The link ends in 16 random characters, and that is the only thing keeping it private. The server deletes a page after it has gone unread for the time set in its configuration.

## Guest links

A guest link lets someone watch one session's conversation as it happens, without signing in and without seeing anything else on your computer.

In the web client, right-click a session → **Share with a guest** → **Create link**. Copy the link then: it is shown once.

- **What a guest sees:** that session's title, your computer's name, and the conversation, updating live. For an engine whose history Rove cannot read, they see the last lines of its terminal instead. Not files, diffs, other sessions or settings. Pictures attached to the conversation do not load for guests.
- **What a guest can do:** type a question, at most 400 characters. It appears in your Inbox with the text they wrote. **Send to the session** pastes it into the session marked as coming from a guest; **Dismiss** drops it. A guest with 5 questions still waiting cannot send more.
- **When it stops:** after 24 hours, when you click **Stop sharing** in the same dialog, or when the session is deleted or archived. Creating a new link for a session ends its old one. A guest who has the page open sees "This link no longer works".

`rove --web` has to be running on your computer for the link to work; the guest sees "offline" otherwise. The link goes through the [encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay) in its own room, with a credential that the bridge accepts for five operations only: reading and following that one session's conversation, and asking. Links survive a restart of `rove --web`. Only their hashes are stored, in `<ROVE_HOME>/.rove/bridge/guests.json` (mode 600).

The TUI has no menu item for guest links yet. Decisions raised by notes and guest questions show up in every Inbox: TUI, web, iOS and Android.
