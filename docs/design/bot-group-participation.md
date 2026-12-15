# Bot groups: @ gets an answer, the rest join when it is theirs

Status: accepted. Round 6 (greetings, who is working, replies) is built in the PR that adds its section.

## Problem

Today the sender's text picks who answers. `groupRecipients` in
`packages/rove-core/src/bots/group.ts` reads `@handle` with a regex; with no
mention only the first member runs, which is why the header says "Rivet replies
first" and the composer says "Replies from Rivet". The owner wants the opposite:
a message goes to the group, and each bot judges for itself whether it has
something to add. A later ruling from the owner sets the final rule: "at就是at某个特殊的回复
然后其他的如果题目内容他们高度关联性对吧 也可以回复啥的 模拟人社交软件的感觉" — an @
gets that bot's answer, and the others join only when the topic is closely
theirs, like people in a chat app. The `@` menu is also a full-width bar with no faces or status.

## What others do

- **Delivery and loop guards.** vercel/board delivers a message to an actor when
  it is mentioned, follows the thread or watches the channel, and skips the
  actor's own posts
  ([inbox.ts#L462-L486](https://github.com/vercel/board/blob/b77cdcda3fe607fdb219eb47a9603bfccbce1318/packages/board/src/server/inbox.ts#L462-L486)).
  A watcher's own writes never wake it
  ([watch.ts#L159-L181](https://github.com/vercel/board/blob/b77cdcda3fe607fdb219eb47a9603bfccbce1318/packages/board/src/server/watch.ts#L159-L181)),
  and its docs warn that two watchers answering each other loop
  ([06-watchers.md#L144-L146](https://github.com/vercel/board/blob/b77cdcda3fe607fdb219eb47a9603bfccbce1318/packages/board/docs/01-board/06-watchers.md#L144-L146)).
  Board is our reference for delivery and loop guards only; it does not let a
  model choose whether to speak.
- **The bot decides.** In Grok's ordinary group chats the bot judges when to
  respond ([docs.grok.com](https://docs.grok.com/grok-bot/chat-and-collaboration)).
- **Silence is an answer.** OpenClaw has an explicit `NO_REPLY` that stays
  silent, distinct from an empty or failed run
  ([docs.openclaw.ai](https://docs.openclaw.ai/channels/groups)).
- **A mention is delivered.** Board delivers to an actor when it is mentioned
  (the same inbox.ts lines above), and in people's chat apps an @ is how you
  ask one person to answer.

## Design

**Every owner message reaches every available member.** There is no fixed
number of rounds or replies per bot, and no default responder.

- **@ gets an answer.** Every available bot the owner @mentions replies, with no
  judgment call first. `@everyone` mentions every member. A mentioned bot that
  is unavailable, fails or is stopped shows that, plainly.
- **The rest judge, with a high bar.** Every other member decides for itself.
  It speaks only if the topic is closely tied to its SOUL's role, its current
  work or what was said before, and it has a contribution nobody made; general
  additions, agreement and politeness stay silent.
- **No @ means no default.** Every member judges, and all may stay silent.
- **Only the owner's @ counts.** An @ inside a bot's reply is that bot talking:
  it never obliges another bot and cannot start a loop.

**Judge, then reply, one member at a time.** Mentioned members skip step 1 the
first time.

1. *Judge.* A short call with the member's own engine, model and endpoint: its
   `SOUL.md`, the roster, whether it was mentioned, earlier group turns, what
   it already said this turn, and the replies so far (sizes under Cost). A member asked again (mentioned or not) is told the owner's
   message was already handled, so it only weighs the new
   replies. The engine adapter runs this bare where it can: Claude gets a
   one-line system prompt, no tools, no settings sources or MCP servers, one
   turn, no saved session, low effort. Codex only lowers its reasoning effort.
   ACP engines get the plain call. 45 s timeout. It must answer one line of
   JSON: `{"speak":true|false,"why":"<category>"}` with `why` one of `asked`,
   `expertise`, `adds`, `answer`, `covered`, `not-mine`, `nothing-new`.
   Anything else counts as a failed judgment, never as "speak".
2. *Reply.* A mentioned bot, or one that chose to speak, gets the full reply
   call.

**The conversation runs until nobody has anything new.** After the owner's
message mentioned members answer first, then every other available member
judges once, in turn, so each sees what the earlier ones said. The unmentioned
ones the rest rotate with the message
number, so nobody is always first. Whenever a bot replies, every *other* member
that has not yet seen that reply (including ones that spoke before, and the
mentioned ones: their mention is honoured once, not on every reply) gets one
more judgment: it may follow up with something new, answer a question, or add
to it. A bot is
never asked about its own reply (Board's loop guard). When a pass brings no
new reply, the turn ends on its own. Only the owner starts a turn; bot text
never starts a new one.

**A resource fuse, not a round count.** A turn stops after 24 engine calls or
10 minutes, whichever comes first, and says so. The call count is checked
before a judgment and again before the reply it leads to; the time limit kills
the call in flight. It caps runaway back-and-forth;
it does not decide who speaks or how often.

**Stop works at any moment**, while judging, replying, or with a draft in the
composer. It aborts the running engine call, skips everything after it, and a
reply that arrives late is dropped. A refresh never reruns anything; a crash
leaves the turn `interrupted` as today. Queue, cancel, attachments, history and
the roster check on queued messages are unchanged.

**Discuss and rounds are removed.** The composer loses the Discuss button and
the "N replies" plan; the bridge ignores a `rounds` argument from an old client.
Stored turns with `rounds`/`round` still read and render.

**Storage.** A turn holds an `open` flag while it runs (busy and crash detection
use it with the pending row), a call count, how it ended (`quiet`, `fuse`,
`stopped`), and reply rows in the order they happened. New row state `silent`
(with `why`) is kept only for a member's first decision in a turn. Old turns
have none of these and read as before.

**Screen.** Rows are not prefilled: replies show as they land, plus one line
for whoever is working ("Rivet is reading…" / "Rivet is replying…"). Members
that passed fold into one faint line; if nobody spoke it says so; a failed
judgment is a light error line; a fuse stop says the conversation ran long.
All "replies first", "Replies from", "First reply" and Discuss copy goes.

**`@` menu.** The same `PickerMenu`, given an optional leading node and an
anchor: a compact popover at the caret (the mirror-div measurement of
[textarea-caret-position](https://github.com/component/textarea-caret-position)),
clamped inside the composer, scrolling past six rows. Rows show `BotAvatar`, the
name, `@handle` and a status from real state: replying (`StatusGlyph`),
available, or unavailable. Keys follow the
[WAI-ARIA combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/):
arrows move, Enter or Tab inserts without sending, Esc closes, IME composition
is never taken. A picked member becomes a badge through the link-badge overlay
already used for pasted URLs; Backspace removes it whole and the sent text is
plain `@handle`. Ordinary sessions' file and command picker is unchanged.

## Cost

Each judge call is small but still
counts against that bot's engine quota. The owner's message costs one full call per
mentioned bot, one judge call per other bot, and one full call per bot that
chooses to speak; each reply then costs at most N-1 more judge calls. Two bots,
one @mentioned and the other with nothing to add, is two calls: the reply and
the other's judgment. If the other speaks too it is four, because the mentioned
bot then judges that reply. With no @ and one bot answering it is three or four. Full replies are
never run and thrown away. The fuse caps a turn at 24 calls.

What a judge call reads, each part cut to 4000 JavaScript characters: the
bot's SOUL.md, earlier group turns (up to the 8 before this one, newest kept),
the owner's message, and this turn's replies (newest kept). The bot's own
replies in this turn are added at 300 characters each. The answer is one line.

## Round 6: greetings, who is working, and replies

The owner looked at a live group where "大家好？" got no answer, an earlier
"你好" got long self-introductions, and asked for the experience
[Convera](https://github.com/CodeFox-Repo/Convera) already has. Convera is the
reference for mechanics only; the owner's rules above win where they differ.

C = Convera at
[`8d3307f`](https://github.com/CodeFox-Repo/Convera/tree/8d3307fe951da141e9787c9e2ded63fade0c0999),
paths under `packages/app/src/`.

| | Convera | #3504 | This round |
| --- | --- | --- | --- |
| Who answers | @ > the author of the quoted message > 1:1 default > open floor, where everyone may pass ([agent-routing.ts#L85-L155][c-route]) | @ answers, the rest judge; all may pass | @ answers; greeting or asking the whole group ("大家好？", "hi everyone", "各位怎么看") counts as @everyone; quoting a bot reaches it; the rest judge |
| Nobody speaks | Silence is fine on an open floor; only a direct offer is reminded once ([executor.ts#L75-L118][c-exec]) | "No bot had anything to add." | A question, request, greeting or "anyone here?" is still caught by the best-fitting bot; acknowledgements may stay silent, and no "nobody spoke" line is drawn |
| Tone | Match the length and register of the message ([agent-projection.ts#L217-L260][c-proj]) | Prompt asked for new content only | A greeting gets a short greeting in the bot's own voice, no résumé, no task list, no thanking the other bots |
| Context | Recent messages plus the replied-to excerpt, speakers named ([agent-projection.ts#L44-L113][c-proj-ctx], [chat-store.tsx#L882-L906][c-store1], [#L944-L974][c-store2]) | Recent turns | Same, plus the quoted excerpt the server read itself |
| Who is working | Agents reply in parallel, each job cancellable ([host.ts#L633-L642][c-host1], [#L896-L945][c-host2]); typing shown only while a send is really running ([agent-host-service.ts#L374-L377][c-typing1], [#L423-L455][c-typing2]); up to three overlapping faces above the input ([home/index.tsx#L514-L529][c-home], [TypingIndicator.tsx#L74-L125][c-ti]); a member panel lists queued/running with a per-member stop ([ChannelHeader.tsx#L294-L321][c-head]) | One "X is reading…" row in the transcript | One compact strip above the composer: up to three overlapping faces, then +N; opening it lists each bot as reading, up next or replying, with Stop for one bot and Stop all |
| Replies | Reply to any message, preview in the input, one-line quote that jumps to the original, reply counts ([chat-input.tsx#L173-L193][c-input], [message-row.tsx#L307-L333][c-row1], [#L382-L403][c-row2], [reply-threads.ts][c-threads]) | None | Same shape: Reply on owner and bot messages, a preview with cancel, a one-line quote that jumps back, "N replies" on the original; no side thread |
| Mentions | Autocomplete and parser skip code and addresses ([mention-autocomplete.tsx#L44-L96][c-auto], [mention-parser.ts#L21-L73][c-parse]) | Caret menu and badges | Kept; the parser also skips code, URLs and email addresses |
| Empty group | Members, roles, example prompts, a way out when one fails ([ChannelEmptyState.tsx#L38-L137][c-empty]) | Blank | Members with faces and availability, one line on how to address them, two examples that fill the composer, Edit group when one is unavailable |

**Addressing the whole group.** The owner's own text, with code, URLs,
email addresses and quoted lines removed, is checked for a greeting or
question aimed at everyone, in Chinese, English, Japanese and a few
European languages: "大家好？", "大家觉得呢", "各位", "你们怎么看", "hi
everyone", "hey all". Narration and closings do not count: "我跟大家说过了",
"all tests passed", "谢谢大家", "bye all". It is treated as `@everyone`.
Mentions and greetings inside a quoted message never count.

**Catching an open question.** Each judgment also returns `fit` (0–3, how
closely the message is the bot's) and `ask` (whether the owner wants an
answer at all). When nobody was addressed and every bot passed, but a
judgment said `ask`, or the text is plainly a question, request, greeting or
"anyone here?", the bot with the highest `fit` answers; ties go by the
rotating order, so nobody is the default. "好的", "收到", "thanks", notes to
self and "no need to reply" stay silent. A failed judgment is shown as failed,
never treated as a pass or a yes.

**Judging at the same time.** The first judgments after an owner message run
up to three at once; bots that decide to speak, and bots that were
addressed, wait as "up next" and reply one at a time in order, so replies
still read each other. A bot that waited while someone else replied judges
again before replying, so it does not repeat. Follow-ups stay one at a time.
The fuse still counts every call.

**Who is working** comes only from the open turn's real rows: a judgment
running, a reply waiting its turn, a reply running. The transcript no longer
has a row per waiting bot. Stopping one bot ends its call and skips it for
the rest of the turn; the others carry on. Stop all is unchanged. A restart
marks the open rows interrupted, as before, so nothing is left lit.

**Replies.** Each owner message has the id `<seq>` and each bot reply
`<seq>.<n>`, where `n` is stored on the row and never reused. The composer
sends only that id; the bridge reads the quoted message from this group's
own files, rejects anything it cannot find, and stores the author and a
200-character excerpt with the new message, so the quote still shows after
the original has scrolled out of the recent window. Quoting a bot, with no
@ in the text, addresses that bot. Queued messages keep their quote.

**Not taken from Convera:** an open floor where everyone may stay silent on
a direct question, an @ that silences everyone else, and bots waking each
other with @.

[c-route]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/agent-routing.ts#L85-L155
[c-proj-ctx]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/agent-projection.ts#L44-L113
[c-proj]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/agent-projection.ts#L217-L260
[c-store1]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/stores/chat-store.tsx#L882-L906
[c-store2]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/stores/chat-store.tsx#L944-L974
[c-exec]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/electron/agent-host/executor.ts#L75-L118
[c-host1]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/electron/agent-host/host.ts#L633-L642
[c-host2]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/electron/agent-host/host.ts#L896-L945
[c-typing1]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/agent-host-service.ts#L374-L377
[c-typing2]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/agent-host-service.ts#L423-L455
[c-home]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/home/index.tsx#L514-L529
[c-ti]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/TypingIndicator.tsx#L74-L125
[c-head]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/ChannelHeader.tsx#L294-L321
[c-auto]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/input/mention-autocomplete.tsx#L44-L96
[c-parse]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/mention-parser.ts#L21-L73
[c-input]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/input/chat-input.tsx#L173-L193
[c-row1]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/message/message-row.tsx#L307-L333
[c-row2]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/message/message-row.tsx#L382-L403
[c-threads]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/libs/utils/reply-threads.ts
[c-empty]: https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/ChannelEmptyState.tsx#L38-L137
