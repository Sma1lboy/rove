---
"@sma1lboy/rove": patch
---

[web] The chat message box gets a round of input fixes. Opening a bot or a chat puts the caret in the box, so typing no longer runs sidebar shortcuts, and a letter typed with nothing focused goes to the box. The box is no longer rebuilt when the conversation finishes loading, which dropped the caret. Enter on an empty box does nothing, and words typed while pictures upload stay in the box after the send. A draft survives a page reload and attached pictures survive switching sessions. Pasting from a spreadsheet or document pastes its text instead of attaching a picture of it. On Safari, the Enter that confirms a Chinese or Japanese candidate no longer sends the message, here and in the other fields. A bot with no open tab no longer shows "no open tabs" beside its chat.
