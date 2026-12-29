# Bot reactions: build plan

A bot puts one emoji on one of the owner's messages when a person would. The model decides whether, on which
message and which emoji. Rove marks nothing by itself: no "read", no "on it" that turns into "done".

Review page (round 1): https://personal.sma1lboy.me/s/rove-bot-reactions
Prototype: `demo.html?bots&react` on branch `proto/bot-reactions`. Open Yuzu, press the five buttons at the top or
type a message. The group is **Release planning**. In the demo the lone 👌 and the emoji arriving 0.9 s before the
words are the goal, not what a real bot did in the test below.

## Decisions

1. **The bot writes it as a hidden first line**, `[react 👌]`, parsed where `[quiet]` is parsed. Not a `rove api`
   verb: a verb costs a tool call and a tool row, shows later, fails in an older Rove, and needs an id on every
   owner message. The line lives in the engine's own transcript, so there is no new store and no push.
2. **Which message.** `[react 👌]` lands on the newest message the owner wrote before that text.
   `[react 😂 "a few words"]` lands on the newest owner message that contains those words (case-insensitive).
   A quote that matches nothing lands nowhere. Several leading `[react …]` lines are each applied.
3. **A fixed set of ten**: 👌 👍 ❤️ 😂 🎉 👀 🤔 🙏 😢 💪 (`BOT_REACTIONS`). All are Unicode 8.0 (2015) or older, so
   Windows, Android and Linux draw them; each has a Lark `emoji_type`. An emoji outside the set is dropped with its
   line. ❤️ is stored with U+FE0F and matched with or without it.
4. **One per message.** A later reaction to the same message replaces the earlier one (free: it is a map). Taking
   one back is not built.
5. **Never on what the owner did not write.** Rove enforces it, not only the instruction: after a `[check-in]`, a
   scheduled turn, a `[ROVE PEER|REPORT|WORKER|ROUTINE]` notice or a connector message from someone else, the
   "newest owner message" is empty until the owner writes again. A quote can still reach an older owner message.
6. **A reply that is only the line shows nothing else**: no bot row, no unread dot, the sidebar line stays.
7. **Look.** The character is plain text drawn by the system emoji font (`font-emoji`: Apple Color Emoji, Segoe UI
   Emoji, Noto Color Emoji). No image is shipped. Single chat: a 26px round chip on the bottom-left corner of the
   owner's bubble, absolutely positioned, so nothing moves when it arrives. Group: chips at the right of the
   owner's row, each emoji followed by the faces of the bots that chose it (`FaceStack`). It arrives with
   `animate-bubble-in` only when the message was on screen before the reaction; history draws it still. Reduced
   motion: none (`motion-safe:`).
8. **Lark and WeChat.** Step 1 changes nothing there; the emoji shows in Rove's chat on the Lark or WeChat
   bubble. Lark's automatic OnIt and DONE stay as they are. Step 2 (own PR) mirrors a bot's reaction to Lark.
   WeChat has no reaction API: nothing.

## What the prototype already has (keep, then finish)

| File | State |
| --- | --- |
| `packages/rove-core/src/bots/react.ts` | `BOT_REACTIONS`, `readReactions`, `withoutReactions`, `reactionComing`, `landReactions`. Final. |
| `packages/rove-web/src/transcript/transcript-data.ts` | `Entry.reacts`; `parsePage` strips the lines from assistant text; `visibleEntries` drops a reply that was only the line; `ownerReactions(transcript)` maps entry index → emoji. Final. |
| `packages/rove-web/src/transcript/transcript-view.tsx` | computes `ownerReactions` for a bot chat only (`chatsAsBot(task)`), passes `reaction` and `reactor` to `EntryView`. Final. |
| `packages/rove-web/src/transcript/transcript-entry-view.tsx` | draws the chip inside the owner's bubble. Final, except the live announcement below. |
| `packages/rove-web/src/ui/chat/transcript.ts` | `REACTION`, `CHAT_REACTION`, `CHAT_REACTION_IN`; `BUBBLE` gained `relative`. |
| `packages/rove-web/src/ui/chat/bot.ts` | `GROUP_REACTIONS`, `GROUP_REACTION`, `GROUP_REACTION_EMOJI`. |
| `packages/rove-web/src/tailwind.css` | `--font-emoji`. |
| `packages/rove-web/src/bots/bot-group-messages.ts`, `bot-group-turn.tsx` | `GroupMsg.reacted`; a reply that is only the line is not a row. Web only: see step 5. |
| `packages/rove-web/src/i18n/bots.ts` | `bots.reacted` in en and zh. |
| `packages/rove-web/src/demo/react-chat.ts`, `react-switch.tsx`, `transport.ts`, `groups.ts`, `main.ts` | the demo behind `?react`. |
| `packages/rove-web/test/bot-reactions.test.ts` | 8 cases, green. |

## To build, in this order

### 1. The instruction (`packages/rove-core/src/bots/store.ts`)

In `agentsMd`, insert this section between `## What the owner sees` and `## Connectors`. Build the emoji list from
`BOT_REACTIONS.join(" ")`, not by hand. `refreshBotRules` rewrites existing homes because the text differs, and a
running session is told through `BOT_RULES_CHANGED` at its next check-in; nothing else is needed.

```md
## Reactions

You can put an emoji on one of the owner's messages, the way a person does in a chat. Begin your reply with a line
that holds only `[react 👌]`, before any tool call: Rove hides the line and shows the emoji on their newest message.
To put it on an earlier message, quote a few of its words: `[react 😂 "final_v2"]`. Only these work:
👌 👍 ❤️ 😂 🎉 👀 🤔 🙏 😢 💪.

React when a person would: 😂 to a joke, 🎉 to good news, ❤️ to thanks, 😢 or 💪 to bad news, and 👌 to an
instruction you simply accept, where that line is then your whole reply instead of an "OK, got it" sentence. Most
messages get none, and a question always gets its answer in words. Never react to a `[check-in]`, a `[ROVE …]`
message, a routine, or anyone who is not the owner.
```

Tested on 2026-12-29 with real bot homes, ten messages each, cheapest models (results in the review page):
Gemini Hydrogen low and Claude Sonnet 5.5 low (both through Antigravity) reacted to 4 or 5 of 10, always with a
fitting emoji and never to the question, the task, the check-in or the peer message. Codex `gpt-5.6-luna` low never
wrote the line in 20 turns and put the emoji inside its sentence instead; it could quote the rule when asked.
Claude Code itself was not tested: `claude` is logged out on that machine. No model made the line its whole reply.
The first wording had no "which emoji for what" examples and did worse (no 👌 at all); keep the examples. A third
wording that added "An emoji inside your sentence is not a reaction: use the line." changed nothing for Codex and
is not kept. Five of the ten test messages were chosen to carry feeling, so the test does not show how rare
reactions are in everyday use.

### 2. Everywhere `[quiet]` is cleaned, clean the line too

A reaction line must never be shown, searched, summarised or sent on. Use `withoutReactions` / `readReactions`
from `react.ts`; do not write a second regex. Read the reaction lines first and strip `[quiet]` after: the other
order turns `[react 👀]` + `[quiet]` into an empty reply, and a quiet check-in then shows its tool rows
(`parsePage` and its test already do it this way).

| File | Function | Change |
| --- | --- | --- |
| `packages/rove-bridge/src/feeds/bot-lines.ts` | `shown` (:64), `rowsOf` (:89), `botSaidOf` (:144) | strip the lines; a reply that was only the line gives no `botSaid` text and is not `fresh` (no unread dot, the previous line stays) |
| `packages/rove-bridge/src/ops/bots/bot-sessions.ts` | `lastSaid` (:77) | same |
| `packages/rove-core/src/engine/headless/host-runtime.ts` | `settle` (~:365-381) | leave the line in `settled` (the web strips it); only make sure a reply that is just the line does not count as "the bot said something" for unread |
| `packages/rove-web/src/transcript/headless-live.ts` | `liveQuiet` (:135), `unsettled`, `unwritten` | while text streams: hide it when `reactionComing(text)`, else show `withoutReactions(text)`; expose the finished lines so `transcript-view.tsx` can land them at once on the newest owner entry (this is what makes the emoji show a moment after the message, not at turn end) |
| `packages/rove-web/src/transcript/screen-chat-view.tsx` | assistant blocks | strip a leading line (terminal-fallback transcript) |
| `packages/rove-core/src/bots/chat-handoff.ts` | `handoffTurns` (:99) | strip; skip a reply that was only the line |
| `packages/rove-core/src/engine/history/session-search.ts` | `matchMessages` (:70) | search the stripped text; a reply that was only the line is not a hit |
| `packages/rove-web/src/transcript/transcript-entry.ts` | `entryCopyText` path | already clean (reads `entry.text`); add the case to the test |
| `packages/rove-ios`, `packages/rove-android` | wherever assistant text is drawn | they do not clean `[quiet]` today either (not found); at least strip the line. Drawing the emoji there is a later PR |

### 3. Mid-turn messages

A message sent while the bot works reaches it mid-turn (#4425, #4430). Check, per engine, that such a message is a
`role: "user"` entry in the web transcript so `ownerReactions` can land on it:
Claude writes it as an `attachment` / `queued_command` record (`packages/rove-core/src/engine/claude-code-local/history-parse.ts:99-102`),
Codex as a steered user message, Antigravity per `acp-local/headless.ts`. Add one history fixture per engine to
the test in step 6. If Claude's record is not an owner entry, make it one in the parser, not in the web.

### 4. Accessibility and the gallery

- `transcript-entry-view.tsx`: when the chip arrives after mount (`reactedLater`), give it `role="status"` so a
  screen reader says "Yuzu reacted 👌" once; a chip drawn with history keeps `role="img"`.
- Add a tile to `packages/rove-web/src/gallery/` for the chip and the group chips.
- Add `demo.html?bots&react` with Yuzu open, and the group, to `SCENES` in
  `packages/rove-harness/e2e/web-align-scenes.ts`.

### 5. Groups (`packages/rove-core/src/bots/`)

The prototype reads the line only in the web (`turnMessages`). Move it to the core so every reader agrees:

- `group-run.ts`: when a reply's text is stored, keep the line (the web needs it), but compute `BotGroup.last` /
  `lastBy` from `withoutReactions(text)`; a reply that was only the line does not become `last`.
- `group-public.ts` (`PublicMessage`), `group-search.ts`, `group-offer.ts`: use the stripped text.
- A group reaction lands on the owner's post of that turn. A reaction with a quote is dropped in a group (the
  prototype does this); reaching an earlier post there is not built.
- Group rules text (the string behind `groupRules`): add one sentence, "The Reactions section of your `AGENTS.md`
  applies here too: react to the owner's message, never to another bot's."
- `bot-group-turn.tsx`: a joined row (no name line) fades its chips while the hover tools show. Better placement
  is an open design point; do not block on it.

### 6. Tests (each once, at the boundary a user hits)

- `packages/rove-web/test/bot-reactions.test.ts` (exists): newest message; only-the-line reply hidden; words kept;
  quote reaches an earlier message; ❤ without U+FE0F; unknown emoji and unmatched quote dropped; replace;
  nothing on check-in or peer; a line that is not first is text.
- Add there: a streamed partial `[rea` is not shown (`reactionComing`); `[react 👌]` followed by `[quiet]`;
  one mid-turn fixture per engine (step 3).
- `packages/rove-bridge/test/bot-said.test.ts`: a reply that is only the line leaves `botSaid` unchanged and not
  fresh; a reply with the line and words gives the words.
- `packages/rove/test/engine/session-search.test.ts`, `packages/rove/test/engine/headless-handoff-submit.test.ts`:
  the line is neither found nor handed over.
- `packages/rove-web/test/` group messages: two bots, one only-the-line reply → one row, two chips.
- `packages/rove/test/state/bots-store.test.ts`: `agentsMd` contains every `BOT_REACTIONS` entry.
- `bun run --filter rove-harness e2e:chat-open` and `bun run web:align` must stay green. On 2026-12-29
  `web:align` failed on this branch in two views that this work does not touch (`group-sort` and `retry-edited`,
  the engine buttons of the new-session bar, 2px); compare with `main` before fixing anything here.

### 7. Docs and changeset

- `docs/BOTS.md`: a short "Reactions" part (what the owner sees, the ten emoji, that the bot decides).
- `docs/BOTS-GROUPS.md`: one line. `docs/LARK.md`: one line saying Lark still shows OnIt and DONE.
- One changeset, `patch`: "A bot can react to your message with an emoji."

### Step 2, a later PR: Lark

In `packages/rove-lark/src/bridge.ts`, when the bot's turn for a Lark message ends (`watchDone`, :73-92), read the
turn's reactions and call `react(message_id, …)` (`lark-cli.ts:48`) with:
👌 `OK`, 👍 `THUMBSUP`, ❤️ `HEART`, 😂 `LOL`, 🎉 `PARTY`, 👀 `GLANCE`, 🤔 `THINKING`, 🙏 `THANKS`, 😢 `CRY`,
💪 `MUSCLE`. The names are in Lark's emoji list (open.feishu.cn, "表情文案说明"); the pictures behind `GLANCE` and
`LOL` were not compared by eye. Whether the automatic OnIt and DONE should stay once bots react is the owner's
call.

## Not checked

- Claude Code as an engine (logged out).
- Two messages in a row on a real engine: the CLI harness sends one message per turn.
- The emoji on Windows, Android and Linux: chosen by Unicode version, not looked at on those systems.
- The streaming path: the prototype reads finished history only.
