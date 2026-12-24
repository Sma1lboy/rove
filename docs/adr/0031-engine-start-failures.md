# ADR 0031 — Why an engine did not start

- Status: accepted
- Date: 2026-12-21

## Context

An engine can fail to start because it is missing, signed out, too old, out of quota or launched with a wrong command. Each entry (new session, archived session, continue, bot, routine, queued message) used to show its own text, and none said the cause.

## Decision

1. The engine's spec (`startFailures`, `loginCommand`, `updateCommand` in `packages/rove-core/src/engine/core/`) owns the patterns and the commands. `engineStartFailure` reads them against the output between the last two exit banners. Pages never match engine output.
2. Exit code 127 is read by the shell's own message: the engine's default binary is `notInstalled`, anything else is `badCommand`.
3. An exit no pattern matches is `unknown` and shows the engine's last three lines. Patterns are added only from output seen from a real engine.
   An engine that got a signal (exit code 129, 130, 137 or 143, or a recorded signal) is `stopped`, whatever its last lines say: the note offers the conversation back and leaves out the output and the engine settings. The launch wrapper's last line and the TUI banner say the same for those codes (`ENGINE_STOP_CODES`); `wrapperBannerCodeFromTail` reads both sentences back. The exit record's `atStart` marks a launch that ended before Rove saw the engine run. A signal there is `stopped` too, unless a pattern above matches, and it keeps the last lines. The sentence says only that the engine was stopped from outside, because "while it was running" and "the conversation is still here" are not true for a kill at the start.
4. Every web entry draws `EngineFailure`. Install, sign in and update open a shell with the command typed in; nothing runs without a press. A session whose engine lives on another computer gets no such button, because the shell opens on this one.
5. Retry never replays a prompt. Text that was not sent goes back to the message box of the session it was meant for, so it is delivered once. A tab that died is started again first (`tab-revive --restart-exited`), then the text is sent. After a bot's failed turn, Retry sends that one message again.
6. A start that fails records the engine's exit at once. The activity observer also checks a known engine's process on every pass, so a later death shows within one pass (10 s) instead of at the next full walk (60 s).
7. `resumeFailed` frees a continue claim even when the row's time changed, because the failed start records an exit and moves it.
8. A bot's engine can stay up and fail each turn instead of exiting (a signed-out Claude does). The headless host puts the same `failure` next to `error` in its live state, only when a pattern matches, so the chat draws the same note. The host prints no runtime warnings, because they would push the engine's own last lines out.
