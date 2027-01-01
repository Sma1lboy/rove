# Use it on a phone

On a phone, Rove shows one page at a time with a bar at the bottom to move between them.

![Three phone screens: the session list, a session with the message box and terminal keys, and the More page with Kanban, Routines, Connectors, Issues, Mods, Archived sessions and Settings](assets/clients/web-phone-tabs.png)

To open Rove on your phone, go to **Connectors → Other devices** on your computer, click **Show code** and scan it. Then approve the phone on the computer ([Through an encrypted relay](WEB-SECURITY.md#through-an-encrypted-relay)).

## The bottom bar

| Tab | What it opens |
|---|---|
| **Sessions** | The session list |
| **Bots** | Your bots and group chats |
| **New** (`+`) | A new session. A half-written one is still there when you return |
| **Inbox** | What needs you |
| **More** | Kanban, Routines, Connectors, Issues, Mods, Archived sessions, Settings |

The bar is not there in a session's terminal, or on a page you open from a chat: the Browser, Files, a file, the diff or a space. Back returns to the chat and its bar.

The number on **More** counts the routines that need you.

The search button above the bar, on the session list, looks through every session by title, branch or pull request number, and through what was said in them. Archived sessions are in the same list, marked **Archived**.

## Gestures

- Long-press a session for its menu.
- In the Inbox, swipe left to mark a row handled. Swipe right to move it to Later.
- In a browser, the phone's own Back (the button, or a swipe from the edge of the screen) does what the page's back button does. It closes an open menu, sheet or dialog first, then goes back one page, and leaves Rove only from the session list. If you opened Rove from a link and have not touched the page yet, Chrome on Android leaves at once.
- The browser's Forward opens the last session or page again. It does not reopen a menu or a dialog.
- Dragging a page to the right also goes back. In a browser, start the drag more than 24 pixels from the left edge: the edge belongs to the browser's own gesture. In the iPhone app the edge works too.

## Inside a session

Tap the title at the top for the session's menu: pin, archive and the rest, the same as a long-press in the list. Type in Rove's message box. The button at the top right switches between the terminal, Chat, files and the diff. The terminal adds a row of keys such as esc, tab and the arrows. In Chat, those keys appear only while the engine waits on a menu of its own.

In the Browser, the address sits between Back and **⋯**, shortened. Tap it to see and change the whole address; **✕** beside it cancels. Open pages are under **⋯ → Open tabs**.

Back from a file, the diff or the Browser goes to where you opened it: the Files list, or the terminal or Chat. The next Back leaves the session. If you reload or switch away while a file is open, the session opens on that file again, and Back goes to the terminal or Chat.

A session opens in Chat. To land in the terminal instead, turn off **Settings → General → Open sessions in Chat**, set per browser. A session you switch to the terminal stays there, and one whose engine Chat cannot read opens there. So does a session whose engine asks something first, such as whether to trust the folder; once you answer, it shows Chat.

Claude Code, Codex and Antigravity also draw their own input box. To hide it, turn on **Settings → General → Hide the engine's input box**. It is off by default and set per browser.

## See also

- [Home screen and notifications](WEB-PHONE.md)
- [iOS app](IOS.md) and [Android app](ANDROID.md)
- [Dictation](WEB-DICTATION.md)
