# Home screen and notifications

Install the web client to your home screen and get encrypted Web Push alerts when no Rove page is open.

![Settings Notifications panel showing toast, sound, and Notify when this page is closed toggles](assets/clients/web-notifications-settings.png)

## Install to the home screen

Use **Share → Add to Home Screen** on iOS Safari, or **Install** on desktop and Android Chrome.

On iOS, the installed app uses separate storage from Safari, so paste the `#token=` link or enter your password once on first launch. Chrome shares your browser profile and stays signed in.

## Notifications while the page is open

Rove alerts you unless the session is on screen in front of you: a background browser tab, another app in front, another page such as Kanban, or the New session form all count as away. The alert names the session and its state, never your code or the reply. With the window visible but another app in front, you still get the sound and a system notification.

## Notifications when the page is closed

Encrypted Web Push tells you when a session finishes, needs you, or fails while you are not looking at any Rove page. It is on by default: your browser asks for permission the first time you send a message, and only that once. A browser that already allows Rove's notifications is turned on without asking. Turn it off, or back on, under **Settings → Notifications → Notify when this page is closed**; Rove never turns it back on for you.

Requires `https://` (or `localhost`). On iPhone and iPad, add the page to your home screen first (iOS 16.4+).

The same subscription carries messages from bots, routines and scripts that call `rove api notify --push` ([API](API-DRIVE.md)). Those arrive even while a Rove page is open, titled with the bot or session that sent them. Each sender can push 6 an hour and all of them together 20, so a runaway bot cannot flood your phone. The Rove iOS app does not receive Web Push yet; use the home screen web app for these.
