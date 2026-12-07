---
"@sma1lboy/rove": patch
---

[web] Share one session with someone who doesn't use Rove: right-click a session → More → Share with a guest. The link shows that session's conversation live for 24 hours, with no sign-in, and nothing else on your computer. A question the guest types waits in your Inbox, and the agent sees it only if you click Send to the session. Stop sharing ends the link at once.

An agent can publish an HTML file as a link with `rove api page-publish --file report.html`. Readers leave notes on the page, the notes come to your Inbox, and the ones you send on reach the session that published it. This needs an artifact-share server set in `pages.server` ([Sharing](https://docs.rove.run/rove/sharing)).
