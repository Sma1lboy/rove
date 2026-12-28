# App Review notes

Text to paste into App Store Connect. Read it again before each submission; nothing here is sent
automatically.

## What to Test

Rove is a coding-agent tool that runs on a person's own computer. This app is its phone screen: it opens
the Rove page that the computer serves, so you can see your coding sessions, read what the agents wrote
and the code they changed, and answer them from your phone.

You do not need a computer to review it. The app has a demo built in:

1. Launch the app. The first screen asks you to connect a computer.
2. Tap **Try a demo**, above the **Scan QR code** button.
3. A strip at the top now reads `Demo · not connected to a computer`. Everything under it runs on sample
   data inside the app.

What to try in the demo:

- The list shows sample coding sessions in two projects. Tap **Verify refund webhook signatures**.
- The session opens on its terminal: a recorded agent conversation, ending on a question the agent asks.
- The button at the top right switches views. **Diff** shows the files the agent changed, line by line.
- Back on the list, the tray icon at the bottom left lists what needs a reply; the gear beside it opens
  settings.
- **new task** at the bottom right opens the form for starting a session.

Actions such as sending a message or starting a session answer "done" and change nothing. **Connect a
computer** in the strip leaves the demo. Nothing about the demo is saved: after a relaunch the app is back
on the first screen.

## Review notes

**What the app is.** A client for the Rove page served by `rove --web`, which a person starts on their
own computer. The phone pairs by scanning the QR code in the computer's Rove page under **Settings →
Connectors → Phone** (or the one `rove --web --preset relay` prints), or by pasting its link. Without such
a computer there is nothing to pair with, so the demo above is the way to review the app.

**What is native (guideline 4.2).** The session screens are the computer's Rove page. Around it, the app
does what a web page cannot:

- Scanning the pairing QR code with the camera, and an attachment sheet with recent photos, camera capture, and files for sending images or documents to a session.
- Keeping the links of several computers in the iOS Keychain, switching between them, and forgetting one (it asks first).
  Holding two fingers on the page opens the list.
- Asking for the microphone, so hold-to-talk works inside the page.
- Haptic feedback on its own buttons and on the page's main actions, swipes and hold-to-talk.
- A native screen when the computer can't be reached, with **Try again now** and the list of computers; it keeps asking and opens the page once the computer answers.
- Opening links to other sites in the app that claims them (GitHub and the like) when installed, else in a Safari sheet over the app.
- Opening a session or space someone shared by link in the same Safari sheet, and a space on another paired computer on that computer.
- Playing a video or a sound from a session's files while it loads through the encrypted relay.
- Reading a PDF from a session's files in the page, and in the system's reader with search and sharing.
- A menu on a held picture (share, save to Photos, copy) and on a held link (open, copy, share).
- A tap on the status bar returns the list or document being read to its top.
- Home Screen and Lock Screen widgets, drawn natively. What a "From your mods" widget shows comes from the user's own
  computer as data: text, numbers and a fixed set of layout pieces built into the app. No code is downloaded or run.
- The demo, served from inside the app.

**Microphone.** Recording runs only while the talk button is held. The audio goes to the user's own
computer, which turns it into text. The app never records in the background.

**Camera.** To scan the pairing QR code or take a photo to attach to a session. Nothing is recorded in the background; pasting the link works without camera access.

**Photo library.** Shown as a recent-photos strip in the attachment sheet so screenshots can be sent in one tap. Only photos the user taps are read and uploaded to their own computer. The Photos button also works through the system picker without granting full library access. **Save to Photos** on a held picture asks for add-only access the first time; it adds that one picture and reads nothing.

**Accounts.** None. There is no sign-up and no login. The pairing link carries a token for the user's own
computer.

**Network.** The app connects to the user's own computer over the local network, a tunnel the
user set up, or Rove's optional hosted relay (`https://relay.sma1lboy.me`). The relay is end-to-end
encrypted and sees only ciphertext, so the phone can reach the computer away from home. The
demo makes no network requests at all.

**Data.** No analytics, no ads, no tracking. The only third-party code is SwiftTerm, an open-source
terminal view.

**Encryption.** The app bundles no custom cryptography of its own. Connections use the system networking
stack; when paired through the relay, the relay loader page loaded in `WKWebView` runs end-to-end
encryption using only WebKit's built-in WebCrypto (`crypto.subtle`). `ITSAppUsesNonExemptEncryption` is
`false`.

**Privacy policy.** https://rove.run/privacy (also linked from the first screen).

## Age rating

The 2026 questionnaire, answer by answer. The app is a developer tool: it shows the user's own coding
sessions and has no content of its own. Every answer is None or No except Unrestricted web access.

| Question | Answer |
| --- | --- |
| Cartoon or fantasy violence | None |
| Realistic violence | None |
| Prolonged graphic or sadistic realistic violence | None |
| Profanity or crude humor | None |
| Mature or suggestive themes | None |
| Horror or fear themes | None |
| Medical or treatment information | None |
| Alcohol, tobacco or drug use or references | None |
| Simulated gambling | None |
| Sexual content or nudity | None |
| Graphic sexual content and nudity | None |
| Guns or other weapons | None |
| Contests | None |
| Unrestricted web access | Yes: the Browser panel can open any frameable https site in an iframe; other links open in a Safari sheet (`SFSafariViewController`) or the app that claims them |
| User-generated content | No: the app shows only the user's own sessions; nothing is shared with other users |
| Messaging and chat | No: messages go to the user's own coding agents, not to other people |
| Advertising | No |
| Gambling | No |
| Loot boxes | No |
| Shared location | No |
| Dating and relationships | No |
| Health or wellness topics | No |
| Parental controls | No |
| Age assurance | No |
| Made for Kids | No |
| Age rating override | None: keep the computed rating |
