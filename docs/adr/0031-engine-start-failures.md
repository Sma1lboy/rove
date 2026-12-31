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
4. Every web entry draws `EngineFailure`. Sign in and update open a shell with the command typed in; nothing runs without a press. Install (changed 2026-12-30) stays on the card: the bridge op `engine.install` runs the vendor's installer without a terminal, shows its last line under the button, and counts it as done only when Rove finds the program. The card then starts the session again, so the person never leaves it and the message stays in the box. When it fails, the card shows what the installer said and offers the same command in a terminal, for an installer that has to ask something. A session whose engine lives on another computer gets no such button, because the shell opens on this one.
5. Retry never replays a prompt. Text that was not sent goes back to the message box of the session it was meant for, so it is delivered once. A tab that died is started again first (`tab-revive --restart-exited`), then the text is sent. After a bot's failed turn, Retry sends that one message again.
6. A start that fails records the engine's exit at once. The activity observer also checks a known engine's process on every pass, so a later death shows within one pass (10 s) instead of at the next full walk (60 s).
7. `resumeFailed` frees a continue claim even when the row's time changed, because the failed start records an exit and moves it.
8. A bot's engine can stay up and fail each turn instead of exiting (a signed-out Claude does). The headless host puts the same `failure` next to `error` in its live state, only when a pattern matches, so the chat draws the same note. The host prints no runtime warnings, because they would push the engine's own last lines out.
9. An engine's spec names its vendor's installer per system (`install.posix`, `install.windows`) and its npm package (`install.npm`). npm is used only when the vendor has nothing else, because a new computer has no Node.js; without npm the button says that Node.js is missing. Installers put programs in `~/.local/bin` or a folder of their own, and most only edit a shell profile that a running process never reads. So `installer-dirs.ts` puts those folders last on Rove's own `PATH` at start and on the `PATH` of every session it opens, and a fresh install is found without a restart.
10. A shell opens as a task's own `tab-1` only when the task has no tab and no live session. A failed start leaves a live shell that no tab list names yet; asking the list alone made Install and Sign in overwrite it and run nothing.
11. An engine can also stay up and wait at its own first screens (a theme, a sign-in, a folder to trust). Its spec's `setupScreen` names them, matched without spaces because the terminal tail loses them. `read-output` then adds `waits`: `signIn` when nobody is signed in, else `setup`. The chat draws the same card, and its button opens that session's own terminal, because the first message is already waiting behind those screens.
