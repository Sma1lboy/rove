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

## Watch links

Let someone watch one session's conversation live without seeing anything else on your computer.

1. Make sure `rove --web` is running on your computer.
2. In the web or desktop client, press the share button at the top right of the session (in the top bar on a phone, or right-click the session → **Share session**), keep **Watch** picked and press **Copy link**.
3. Send the link right away. Rove shows it only once; after that the button reads **Create new link**, which ends the old one.

- **What a guest sees:** the session title, computer name, and live conversation (or terminal tail when Rove cannot read the engine's history; the tail starts where the engine started, so the shell prompt and the command Rove typed to start it are left out, also for someone you invited to work together). No files, diffs, other sessions, settings, or attached images.
- **What a guest can send:** a question up to 400 characters (at most 5 pending at a time). It arrives in your Inbox across TUI, web, iOS, and Android; **Send to the session** pastes it marked as from a guest, **Dismiss** drops it.
- **Ending access:** links expire after 24 hours, when you press **Stop** beside the link under **Who can get in** and confirm (in any web or desktop client on that computer), when you create a new link, or when the session is archived or deleted.

## Work together links

Invite up to 8 trusted colleagues into one live session so you can read, scroll, draft, and send follow-up prompts together while keeping distinct identities.

1. Make sure `rove --web` is running and the session has started with an engine that supports structured history and input detection.
2. Press the share button on the session and pick **Work together**.
3. Read the warning about running commands, enter their name and press **Copy link for …**. The link is shown only once; **Invite someone else** makes one for the next person.

- **Three distinct roles, checked on every server request:**
  - **Owner:** full control of the session, permission/tool approvals, sharing, and revocation.
  - **Trusted participant:** enters only the one shared session with independent scroll position and draft, sees the same live replies, sees who sent every message and queued prompt, and can send messages directly (or queue them while the agent is busy) and edit/cancel their own unsent queued items.
  - **Guest (Watch link):** unchanged; cannot call participant send or queue operations.
- **Hard boundaries & host risk:**
  - Participant messages are wrapped with a `[ROVE PARTICIPANT …]` attribution block and never impersonate the owner or carry owner authorization.
  - Participants cannot approve permission prompts/gates, switch sessions, read other workspaces, edit settings, or access a raw PTY/terminal. When the session is waiting for an approval prompt, delivery pauses and shows that only the owner can confirm.
  - **A participant's message can make the agent run commands on your computer.** Keeping approvals to the owner only helps while the session asks for them. A session started with permission prompts off (`--dangerously-skip-permissions` or `--permission-mode bypassPermissions` in Claude Code, `--dangerously-bypass-approvals-and-sandbox` in Codex) never asks, so one message is enough. Rove starts engines this way unless you turn off **Settings → Engines → Skip permission prompts**.
  - The invite dialog says so when it finds such a flag on the running engine. In every other case it tells you to assume the same, because the engine's own config or a mode change inside the session can also turn prompts off.
  - Chat roles are not an OS sandbox. Sessions on engines where Rove cannot reliably distinguish approval menus from the message box refuse direct participation and stay on the ordinary guest confirmation path.
- **A message that cannot go in yet:** the participant sees why beside it (the agent is still on a step, is out of usage, or cannot take a message right now) and one line saying the message is kept and goes in once the agent can take it; nothing about your computer is shown.
- **Revocation:** pressing **Remove** beside a name under **Who can get in** immediately closes their active sockets, rejects reconnects with their old link/token, and drops any of their unsent queued messages before delivery (messages already mid-paste cannot be recalled and the toast says so). **Stop all sharing** ends the Watch link and removes everyone at once.

Both guest and participant links travel through the [encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay) in isolated rooms and survive a `rove --web` restart. The TUI has no menu item to create share links yet.

## See also

- [Sign-in and remote access](WEB-SECURITY.md)
- [Web client](WEB.md)
- [API drive verbs](API-DRIVE.md)
