---
"@sma1lboy/rove": patch
---

[web] Rove now calls you whenever the session is not on screen in front of you, including a background browser tab, another page, or while you write a new session. Alerts say what happened ("Needs input", "Done"), a newer one replaces the older one for the same session, and the page title shows the same number as the Inbox. That now includes having another app in front of a visible Rove window.

[web] Notifications when the page is closed are on by default, on phones and computers. Your browser asks once, when you send your first message; if it already allows Rove, it is turned on with a "Turn off" button beside the notice. Turning it off in Settings stays off. Browsers on the same computer, opened without signing in, now get them too; before, the first alert silently cancelled the subscription.

[daemon] Handling an item in the Inbox clears its session row too. After a daemon restart the sidebar keeps showing what the Inbox still holds, without alerting you again and without bringing back what you already handled.
