# Notifications and sound

Rove reports three severity levels: `done` (green), `needs_input` (yellow), and `error` (red). Yellow and red outrank green.

![Settings → Notifications with toggles for toasts, sound, chime volume, cross-session alerts, and finished turns](assets/reference/settings-notifications.png)

- **Toasts:** 4.5-second in-app popups. Error toasts always appear.
- **Desktop notifications:** OSC 9 terminal notifications (iTerm2, kitty, WezTerm, Ghostty), including over SSH; controlled by `notifications.sound.enabled`.
- **Sound:** Plays a chime through the first available system player (`ffplay`, `mpv`, `afplay`, `aplay`, etc.) at `notifications.sound.volume`.

In-app popups and phone pushes follow the same rules. A muted session sends neither. With finished turns turned off, only `needs_input` and `error` come through. A session that another session started stays quiet, except when it asks you a question (`gate-raise`). When a turn ends with a question for you or a missing report, you get one `needs_input` alert and no `done`.

To silence one noisy session while keeping its unread dot, right-click its sidebar row and choose **Mute notifications**.
