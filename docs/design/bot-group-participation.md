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
   replies. The engine adapter limits this call: Claude gets a one-line system
   prompt, no tools, no settings sources or MCP servers, one turn, no saved
   session, low effort; Codex runs read-only with approvals never, its shell and
   MCP servers off, at low reasoning effort; ACP engines stay in their ask-first
   mode with every permission request cancelled. 45 s timeout. It must answer one line of
   JSON: `{"speak":true|false,"why":"<category>"}` with `why` one of `asked`,
   `expertise`, `adds`, `answer`, `covered`, `not-mine`, `nothing-new`.
   Anything else counts as a failed judgment, never as "speak".
2. *Reply.* A mentioned bot, or one that chose to speak, gets the full reply
   call: the bot's private-chat engine flags and kept permission mode, with its
   tools, skills and MCP servers (see "A reply is the bot at work" below).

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
30 minutes of work, whichever comes first, and says so; a reply on its own
stops after 10 minutes of work. Time a reply spends waiting for the owner to
answer its question counts toward neither, and the turn's saved deadline moves
by the same wait, so a reader never sees the turn released while it waits. The call count is checked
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
that passed fold into one faint line; if nobody spoke it says so. When every
judgment failed and no bot replied or chose to stay quiet, one light error line
per cause names those bots and what to do (sign-in or API key refused, took too
long, unreadable answer, engine error). A failure next to a reply or a pass
shows only as that member's state under Members. Only the cause is saved, never
the engine's error text. A fuse stop says the conversation ran long.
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
| Replies | Reply to any message, preview in the input, one-line quote that jumps to the original, reply counts ([chat-input.tsx#L173-L193][c-input], [message-row.tsx#L307-L333][c-row1], [#L382-L403][c-row2], [reply-threads.ts][c-threads]) | None | Same shape: Reply on owner and bot messages, a preview with cancel, a one-line quote that jumps back, "N replies" on the original |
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
self and "no need to reply" stay silent: with no @, such a message runs no
judgment at all, so no model can override it, and a greeting that says
"不用回复" does not reach everyone. Ties in `fit` go by the rotating order,
not by which judgment finished first. A failed judgment is shown as failed,
never treated as a pass or a yes.

**Judging at the same time.** The first judgments after an owner message run
up to three at once; bots that decide to speak, and bots that were
addressed, wait as "up next" and reply one at a time in order, so replies
still read each other. A bot that waited while someone else replied judges
again before replying, so it does not repeat. Follow-ups stay one at a time.
The fuse still counts every call.

**Who is working** comes only from the open turn's real rows. A row in the
reply stage counts from the moment it starts, before any text: a reply now runs
tools, and a bot running a long command with nothing written yet must still
have a Stop in the strip and in Members. The row gets `typing` once its first
non-blank text streams, which is what puts its words in the chat. Judging and
waiting its turn stay invisible.
The transcript no longer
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

### Layout, threads and the group board

The owner then asked for "白板 + slack 那种… 右边 sidebar", and for the
many-bot group to look better overall.

| | Convera | Board | #3504 | Rove now |
| --- | --- | --- | --- | --- |
| Layout | Channel in the middle, a real right column that closes when you switch room ([home/index.tsx#L372-L411](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/home/index.tsx#L372-L411), [#L540-L553](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/home/index.tsx#L540-L553)) | Left nav, channel, a closable thread pane on the right; full screen on narrow screens ([App.tsx#L121-L175](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/inspector/App.tsx#L121-L175), [style.css#L162-L168](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/inspector/style.css#L162-L168)) | One column of bubbles | Rove's left rail stays; the middle is a compact message list; a closable right column with Members, Threads, Board and Settings; a sheet on phones |
| Messages | Same author grouped, time on the first, hover Reply/Copy ([message-row.tsx#L219-L293](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/message/message-row.tsx#L219-L293), [chat-content.tsx#L255-L306](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/message/chat-content.tsx#L255-L306)) | Hover and reply count open a thread ([message.tsx#L446-L465](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/inspector/message.tsx#L446-L465)) | Owner bubbles, bot rows | Name, face and time on the first of a run; later messages from the same author tuck under it; a run breaks at a new author, a quote, a thread reply or a gap of more than five minutes; day dividers; your own messages show "You". Actions on hover, focus and touch: Reply, Copy, Thread, Add to board |
| Header | Stacked faces and a member count that open the member list ([ChannelHeader.tsx#L139-L158](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/ChannelHeader.tsx#L139-L158)) | — | Group face and "N bots" | Stacked faces and count; pressing them opens Members; one back on phones |
| Members | Per-member status and Stop ([ChannelHeader.tsx#L163-L215](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/ChannelHeader.tsx#L163-L215), [#L275-L322](https://github.com/CodeFox-Repo/Convera/blob/8d3307fe951da141e9787c9e2ded63fade0c0999/packages/app/src/renderer/components/chat/ChannelHeader.tsx#L275-L322)) | — | Dialog only | Owner first, then each bot: face, the first line of its SOUL (only for this group's members), and reading / up next / replying / idle / unavailable, with Stop |
| Threads | In-stream quote jump only | A post and its replies, a reply box in the pane ([thread.tsx#L68-L91](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/inspector/thread.tsx#L68-L91), [#L130-L160](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/inspector/thread.tsx#L130-L160)); posts and replies are separate writes ([board.ts#L703-L709](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/inspector/board.ts#L703-L709)) | — | Any message can start a thread. The pane shows the root and its replies and has its own composer; bots answer inside it with the thread as context. The main list shows **View thread** under the root; it carries no count because the index holds owner turns, not replies. Quotes still jump both ways |
| Shared record | — | Signed channel messages with thread roots, replyTo, tags and task state, not free drawing ([folds.ts#L19-L91](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/src/contract/folds.ts#L19-L91)); writes are checked, a reply must read its parent, the server sets `by`, retries do not duplicate ([writes.ts#L165-L190](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/src/server/writes.ts#L165-L190), [#L245-L279](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/src/server/writes.ts#L245-L279), [#L334-L357](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/src/server/writes.ts#L334-L357)); access is per actor ([09-access.md#L19-L30](https://github.com/vercel/board/blob/ef71cee600d536159b39fe3ff3ada8a0a1abc4ac/packages/board/docs/01-board/09-access.md#L19-L30)) | — | The group board, below |

**What the board is.** One board per group: a short list of the things
the group has settled. Not a drawing canvas. Each item has a stable id
(`b-<n>`, never reused), a kind (`point`, `todo`, `decision`, `link`), up to
280 characters of text, a URL for links (https only, up to 500 characters),
who wrote it, when, and the message it came from when there is one. A todo
can be ticked done and unticked; the item records who did it. At most 100
items; the owner can remove any item. It is stored next to the group's
messages in `board.json` and written under the group's lock, so an owner and
a bot writing at once both land.

**Who writes.** The owner adds items from the Board tab or with "Add to
board" on any message (the source link points back to it). A bot writes by
ending a normal reply with one fenced block:

    ```board
    todo: Draft the release notes
    decision: Ship Friday 10:00
    point: CI is green on main
    link: Release notes | https://example.com/notes
    done: b-3
    ```

A reply that is only a block still counts: the message shows what it
wrote to the board. A fenced example in the middle of a reply is never
read. Only a complete block at the very end of a reply from a bot this turn
really ran is read: at most five lines, unknown kinds and bad links
dropped, `done:` only for an existing todo. The author is the bot that ran,
never a name in the text. The block is removed from the message before it
is saved, so the chat shows no markup. A reply that arrives after Stop
writes nothing, and nothing is replayed on refresh; it costs no extra model
call. Every judgment and reply prompt carries the newest 20 board items in
at most 1,500 characters, and tells the bot the syntax. The owner's own
messages are never parsed for it.

**Threads.** A thread's id is its root message id. A message sent in a
thread stores that root; a reply to a message already in a thread joins the
same thread. A small index per group (`threads.json`: every message number
per thread and its newest time) lists them, so the Threads tab and the pane
never scan history; the pane pages back 30 at a time.
A thread turn's context is the root plus that thread's last eight
messages, not the main channel.

**Scrolling.** The list follows new messages only while you are at the
bottom; reading above, a new message, a poll, loading older messages or a
jump from a quote leaves you where you are, and "Jump to latest" brings you
back (the same `JumpToLatest` and day dividers the session transcript uses).

**Not taken from Convera:** an open floor where everyone may stay silent on
a direct question, an @ that silences everyone else, and bots waking each
other with @.

## Round 9: what a real conversation measured

Two separate conversations with four Claude Sonnet bots: thirteen messages
on `f77c4ce4` (about RDS cost), and fourteen on this branch (about moving a
Node service to the cloud). The questions, reply lengths and interruptions
differ, so each row says what happened in each conversation; it is not a
controlled comparison, and the call counts are not a saving rate. The numbers
are from the saved turns and from the page, sampled while each turn ran.

What the rows do not say. An open question shows its first words only after a
judgment (about 2 s), and a bot named in a later reply answers after that
reply ends (15.5 s in one turn). Bots that join on their own write at the
same time and cannot see each other's text, so two can make the same point.
A bot reads the last 60 messages or 48 KB, whichever is less, and replies
older than the four newest messages are cut to 1,200 characters: message 14
could quote message 1 because fourteen short messages fit, not because
nothing is ever dropped.

| | On `f77c4ce4`, 13 messages | On this branch, 14 other messages |
| --- | --- | --- |
| First words on screen, bot called by @ or name | about 5 s, then the whole reply at once | 1.4–2.5 s, then it grows as it is written |
| First words, open question | 13–16 s | 3–4.5 s |
| "大家好" to four bots | 7 calls, 25 s | 4 calls, 4–5 s |
| "好的，那就这么办" | 4 calls, nobody answers | 0 calls |
| Engine calls | 86 for 13 messages | 59 for 14 messages |
| "What were my first two messages?" at message 14 | could not see messages 1–4 | quoted both |
| Bot items on the board, never asked for | 12 after 8 messages | 0; 4 after one message asked for them |
| "等等" sent during a 2,278-character reply | queued until it finished | the reply stops within 2 s and keeps its words |
| Processes left behind | 8 MCP servers | 0 |

**Called bots answer without a judgment, all at once.** "Called" is an @, a
message to everyone, a quoted author, or now the bot's name at the start of
the message. Every other bot judges at the same moment, and one that decides
to speak starts its reply as soon as its own judgment lands. Nothing waits
for another bot to finish.

**The order on screen is the order the first words arrived.** A reply's row
moves below the rows that already have text when its first stream frame (or,
for an engine that does not stream, its whole text) arrives, and never moves
again. The rotation by message number only breaks ties for who is picked
when nobody volunteers.

**Considered and withdrawn: one bot per repeated hello.** For a few hours
this round answered the second and later "你们好" with a single bot, taking
turns. The owner's "交替" meant something else: whoever answers first is on
top. Every greeting to the group is answered by every bot, every time, and
the code has no notion of a repeated greeting.

**No second judgment before a reply, and no judging each other's replies.**
A volunteer's reply prompt says: read what has landed, and answer exactly
`PASS` if it covers your point. `PASS` becomes a silent row. After the
replies, a bot is judged again only if a reply that landed after its own
names it, once per message. This replaces "everyone re-judges after every
reply", which was most of the 86 calls.

The cost of answering at once: volunteers that decide in the same second do
not see each other's replies, so two of them can make the same point. The
serial version avoided that and took 27 s for three replies to an open
question.

**Replies stream.** The reply subprocess writes each growth of the text to
stderr as `GROUP_TEXT_MARK` plus base64, at most every 120 ms. The run loop
saves it on the row as `partial` with `typing`, and the page polls every
350 ms while a row is typing. A trailing board block and a reply that is so
far a prefix of `PASS` are not shown. Stopping a reply keeps `partial` as
its text with state `stopped`.

**A reply is the bot at work.** The owner's correction: "群里权限我当然允许他们
写文件呀", "理论上都是类似单独bot的agent". `_bot-group-reply` runs the bot's
private-chat argv (`botEngineFlags`) and restores the mode kept for its private
tab (`restoreKeptMode`); only the judge keeps the limits above. Its folder is
`bot-groups/<group>/<bot>/<thread or main>` with an `AGENTS.md` made of the
bot's own `AGENTS.md`, its `SOUL.md` and `MEMORY.md` copied in (an engine
whose workspace is this folder, like Antigravity, would otherwise ask the owner
before reading its own identity), and group rules (never private history or
other groups; repository work goes to a `rove api add` session), and its
skills linked in. Codex's private "ask first" mode is workspace-write with
approvals on request, so writes inside its folder never ask; a group reply
adds `--asks-first`, which turns that one mode into a read-only sandbox with
approvals on request, so every write and command reaches the owner's card.
Private chat is unchanged, and a bot that skips approvals still skips them.

Approvals and questions: the child queues `host.ask` cards one at a time, gives
each a unique id, and writes it to stderr as `GROUP_ASK_MARK` plus base64; a
close frame names the id it closes, so a late close cannot clear the next card.
`runMember` keeps the open card per group, message and bot, the run loop puts
it on the row as `ask`, and the page draws the private chat's card under the
bot's line. `bots.groupAnswer` takes group, message, bot, card id and key and
refuses any other card, a key it does not offer, or a card already answered;
guest links cannot reach it, and no bot or message text can. The answer goes to
the child on stdin. Skip sends deny. When an engine gives up after a deny and
returns nothing (Antigravity does), the row fails as `declined`, shown as "you
declined a step", never as an engine error.

Stop: the child runs in its own process group; Stop, the time limits and
`bots.groupStop` snapshot its process tree and signal the group and every
descendant, TERM then KILL. A session the bot started with `rove api add` runs
under the daemon, not under the reply, and keeps going.

Identity: while a reply runs, `~/.rove/group-runs/<pid>.json` records
the bot, its session, the group, message and thread, and a nonce that is also
on the child's command line. `rove api` counts as that bot only if that pid is
its ancestor and the ancestor's command line carries the nonce, so a stale file
or a reused pid proves nothing; the message text never sets it. A session it
starts gets `dispatcher.group`; reports back to a group are not wired yet, so
a worker's reply to such a dispatcher is refused instead of reaching the bot's
private chat.

**Context is 60 messages or 48 KB**, with replies older than the four newest
messages cut to 1,200 characters, instead of eight messages.

**The board is the owner's.** A bot's board block is applied only when the
owner's message asks for the board (`wantsBoard`); the reply prompt carries
the syntax only then.

**Cutting in.** A message that starts with a stop word (`interrupts`) and
arrives while a turn runs stops that turn and is sent next. "那就这么办" and
similar closings start no calls.

**Wording that now routes.** An @ with no space around it, full-width `＠`,
`@all` / `@所有人` / `@大家`, "每个人都说说", and a name at the start of the
message. "你们谁懂 k8s" is a question to whoever knows, not to everyone.

**Group info replaces the tabbed side panel.** The owner's words: the right
side "根本没有任何用户动线", and after a first pass with two tabs, "可能需要
一种新的组件形式". It is now one column that scrolls: Members (click to @,
icon for the private chat), Board (items with a mark for their kind, **+**
in the heading), Threads (only when there are any), Group (rules folded,
Edit, Dissolve). It is closed by default. "+N on the board" under a reply
opens it at those items.

**Telling groups and bots apart.** A group row's second line is the owner's
last message; a new group whose name is taken gets a number; right-click or
long-press a group row for Open, Edit and Dissolve. Each member's name has a
colour by its position in the group (`memberTone`, the theme's syntax
colours), because bots that keep the built-in look share two faces.

## Round 10: what other products' layouts changed here

The owner asked to borrow from Buzz, Scout, AgentChattr, Commonly, AgentsMCP
and Multica where their layout is better. Read from their screenshots and,
where the clone had it, their code.

| Taken | From | Why |
| --- | --- | --- |
| The room row's second line is "who: what they said" | Scout and Multica room lists | The owner's own last message told two groups apart; the newest reply says what happened there since |
| Dots on the room row while a bot there writes | Buzz's working chip on the channel row, Multica's status-bar spinner | You can leave a group and still see it is answering. Shown only after first words, like every other typing mark |
| Open to-dos counted in the header, one click to the board | Commonly's "0 to do", Buzz's member count | The board was two clicks away and gave no sign it held anything |
| Message actions without a box, at the message's bottom right | The owner's own note on the floating toolbar | The boxed bar covered the row above, and a focused row showed a second one |

The last line of a message keeps room for the four actions (`msg-tail` in
`tailwind.css`): when the text would reach them it wraps instead, so they
never sit on words. They show on hover, on keyboard focus of one of them, and
on a phone after tapping the message; a row no longer draws an outline or a
tint.

**Left alone.** AgentChattr's tinted bubbles and its always-open Jobs and
Rules columns (they take the chat's width; ours is one column that opens on
demand). Buzz's reactions and its rule of answering in a thread under the
mention (replies here are read in the main stream, and threads are opt-in).
Multica's floating chat window (it is one person with one agent). Scout's
"Open work" strip on top of the stream: the header count does the same job
without pushing messages down.

## Round 11: one stop per bot, typing stays in its thread, the owner's face

The owner pointed at four things in the running chat.

**The composer has no stop button.** Each bot is its own caller, so one
button that ends all of them did not belong next to Send. The reply being
written carries its own stop at its bottom right (`Row` in
`bot-group-turn.tsx`), which calls `bots.groupStop` with that member. "Stop
all" stays in the typing strip's menu, and a stop word still cuts in. Measured
with two Claude bots asked for 800 characters each: both were writing at
2.8 s, Rivet was stopped at 3.2 s with 138 characters shown, Rove went on
from 86 to 1007 characters and ended normally at 16.4 s. The draft typed
meanwhile was still in the composer, and the composer showed no stop button in
any of the 33 states the page went through.

**Typing belongs to the place the reply lands.** `turnIn(turn, thread)` picks
the running turn only for the stream it belongs to. The main chat's strip gets
`turnIn(turn)`, a thread pane gets `turnIn(turn, root)` and also draws that
turn itself, so the words appear there as they are written instead of when
the reply ends. In 28 samples of a thread reply the main chat showed no strip
and no reply being written; the thread showed both in 13. The two composers
share one wrapper now: their top and bottom edges were 4 px apart (891 and
895 in a 900 px window) and are equal.

**The owner has a face.** A plain person icon stood where every bot has a
character. The owner's face is built from the same parts as a bot's
(`bot-owner.tsx`), the ready-made character Fred by default (it was brown
short hair and a crown before the plush faces) so it is not mistaken for a bot. `bots.ownerLook` and `bots.ownerLookSet`
keep it in `bot-groups/owner.json`, so a second browser shows the same face;
a null look brings the default back. Uploading a picture was left out: bots'
own pictures come from files in their home, and the owner has no such folder.

**A mention badge's name is centred in its pill.** The pill and its icon are
centred on the line, which suits a name that starts with a capital ("Alfred":
ink centre 0.12 px from the pill's) and typed Chinese (0.5 px). An
all-lowercase name sat low ("everyone": 3.12 px, with 8 px of pill above the
letters and 2 px under the tail of the y). Moving the pill down was tried
first and dropped: it trades that against every other name and the text
beside it. Instead the name alone is lifted inside the pill by its shape
(`badgeLift` in `link-badges.tsx`): 0.09 em when it has no capital, digit or
ascender, 0.035 em more when a letter hangs below the line. "everyone" moves
up 2 px, to 1.12 px from the centre with its letter bodies in the middle;
3 px centred the whole word and left the letters visibly high. The textarea
keeps the name's width, so the caret and line wrapping are unchanged; the
cost is that such a name's baseline is up to 2 px above the text next to it.
Link badges go through the same rule; a URL has tall characters, so it moves
by the tail's half pixel at most.

## Round 12: a group opens the way a single bot does

The owner: opening a group was slow, and it did not follow what a single bot's
chat already did. Measured in Chromium on a sandbox with two 60-turn groups and
150 ms added to every frame each way, median of three runs. "Complete" is when
the latest page of messages is all there; before, a group showed its last turn
first and the rest one round trip later, with the last message moving 361 px.

| | group before | group after | single bot |
| --- | --- | --- | --- |
| first open, complete | 633 ms, 2 steps | 355 ms, 1 step | 352 ms |
| leave and return, complete | 321 ms, 2 steps | 25 ms, 1 step | 12 ms |
| reload, complete | 976 ms, 2 steps | 57 ms, 1 step | 37 ms |
| reload, group rows in the sidebar | 671 ms | 39 ms | 28 ms (bot rows) |

Three causes, each one something the single chat already had
(`transcript-load.ts`):

- The messages lived in `GroupChat`'s state, which is thrown away with the
  component, and the component is keyed by group. `useGroupTurns` now starts
  from a copy kept per group in memory (`heldTurns`, 30 groups).
- Nothing survived a reload. `bots.groups` is in `KEPT_OPS`, and the last 12
  turns and header of the 6 most recent groups are kept in `localStorage`
  (`rove.web.group`), per computer, written only when no reply is in progress
  and deleted when the group is dissolved or reported unknown.
- The earlier messages were asked for only after `bots.groupRead` answered.
  The latest page is now asked for at the same time (`bots.groupHistory` with
  the largest `before`, which an older bridge answers too), and the stream
  waits for it rather than drawing the last turn alone. Hovering a group row
  asks ahead, like a bot row.

What is shown before the bridge confirms it is a copy, so three rules apply
until `bots.groupRead` answers. A reply that was still being written is not
drawn: left mid-reply and reopened after it finished, the chat showed the
finished reply at 414 ms and never the half-written one. Send works at once
and waits for the answer itself, then goes out with the confirmed version; if
the confirmed members are not the ones on screen, nothing is sent, the draft
stays and the composer says the members changed. A page of messages that does
not join what is held replaces it (`mergePage`), so messages written while the
group was closed leave no hole.

`e2e/web-chat-open.ts` holds this for both kinds of chat on the demo: first
open on slow replies, return and reload while no reply arrives, Enter before
the first reply, and a member added unseen. It waits on what the page shows,
never on a time.

## Round 13: a long single chat stays where it is

Seen on a real bot with a long working history: its chat opened on 6 messages,
then 15, then 26, each step pushing the newest one down; coming back to it
went 26, 6, 15, 26 again. Measured in Chromium on a sandbox bot with 41 turns
of 12 tool calls each (over 1,000 stored messages, 123 rows when all are loaded),
150 ms added to every frame each way, median of three runs. "Newest in place"
is when the last message is on screen at the spot it then keeps.

| desktop, 1440 wide | before | after |
| --- | --- | --- |
| first open, newest in place | 695 ms, pushed down 276 px | 370 ms, 0 px |
| leave and return, newest in place | 675 ms, 31 rows fall to 7 and refill | 27 ms, 31 rows stay |
| reload, newest in place | 701 ms, 7 rows then four more steps | 54 ms, 31 rows at once |
| scrolled to the first message, then leave and return | 123 rows fall to 7 | 123 rows stay |
| send from the page, reply shown | not measured | 1.6 s, rows 31 to 33, still 33 on return |

At 390 wide a page of rows already fills the screen, so nothing was pushed
there; coming back and reloading still dropped the rows loaded by scrolling
(123 to 7), and now keep them. With no added delay the same steps happen
within 100 ms, which is why this only showed through the relay.

One page is the 50 newest stored messages, and a run of tool calls folds into
one row, so a page of a working bot is five to seven rows. Three causes:

- A thread shorter than its box sat at the top, and the view loads earlier
  pages until it has two screens of rows, so each page pushed the rows already
  shown downward. A chat with more history than one page now sits at the
  bottom of its thread (`CHAT_THREAD_END`); a chat that fits one page keeps
  its place at the top.
- Every mount read the newest page again and replaced what was loaded.
  `useTranscript` now reads on from the position its copy ends at, up to four
  pages; further behind than that, or when the bridge says the session changed
  or the file shrank, it starts over from the newest page as before.
- The copy kept for a reload was one page. It is now the newest pages that
  fit 256 KB (`transcript-kept.ts`), cut only at a page edge so the cursor for
  "earlier" stays the one the bridge gave for that edge. Hovering a row used
  to overwrite that copy with one page; it no longer does.

Scrolling back had one more move: the first scroll shows "Jump to latest",
which grows the padding under the thread, and the position was restored from
the thread's whole height, so the row being read slid up 34 px. It is restored
from the height of the messages alone.

History is unchanged: the same pages are read with the bridge's own cursors,
nothing is skipped, and the check counts every turn in order after scrolling
to the start. No bridge or protocol change, so an older bridge behaves the
same.

`e2e/web-chat-open.ts` holds this on the demo's long chat
(`demo.html?bots&long`, 30 turns of 10 tool calls served a page at a time):
the newest message does not move while earlier pages load, a return and a
reload show every row that was loaded, a row being read stays put when a page
loads above it, and all 30 turns are there in order at the start. On the old
code it fails the first three. `bun run --filter rove-harness bench:chat`
prints the table above for the demo's long chat, or for a real one:
`--url <web> --long '<row selector>' --other '<row selector>' --turn '<regex
with the turn number>' --turns <n> --lag <ms> --width 1440|390`.

## Round 14: from talk to tracked work

The owner's own case: "mock几个任务", the bot listed tasks and asked whether to
put them up, the owner said "放呗", both bots said they could not, and the board
stayed empty. Three causes, all in code: a bot's ```board block was applied only
when the owner's message matched a keyword list (`wantsBoard`), the prompt told
bots the board was not theirs, and group bots had no tools then.

What changed:

- A block written without being asked is kept on the reply as `offer` and drawn
  as a suggestion (`bot-group-offer.tsx`). The prompt (`BOARD_OFFER`) tells bots
  to suggest and never to say they cannot.
- `settleOffer` (`group-offer.ts`) runs before any bot is called. A yes takes the
  offer only when it is the single open one in the turn before and its reply is
  the last one with text, or when the owner replied to that message. Two offers
  or a later speaker give `took: unclear`; an acknowledgement (`ACK`) is never a
  yes, and quoting the offer makes only the agreeing ones (`AGREE`: 好, 行, ok)
  count, never 收到 or 知道了; a refusal closes it. A turn settled this way calls no bot.
- `wantsBoard` no longer matches a question or a negation, so "白板上有什么？"
  and "先别记到白板" cannot write.
- `applyBoard` returns an open item with the same kind and words instead of
  writing it again.
- `bots.handOff` (`bot-group-follow.ts`) takes one message ref or one board item
  id, reads the text from the store, creates one Kanban issue or sends one
  message to one session, and records it in the board file (`sent`). The same
  source to the same place returns the earlier record. With `dry` it returns
  the text it would send and does nothing; the dialog shows that text, so the
  preview and the send come from one expression. Nothing a bot writes can
  reach this op.

Left out on purpose: bots cannot hand off through the board; a yes is read by a
word list, with the buttons as the way through when it does not match; a
hand-off to a session records that the message was sent, not that the work was
done; sessions on another computer are refused.

Checked in a sandbox group of two real bots at 1440 and 390: the owner's two
sentences put four items on the board with no second bot call; two lists and
"可以" added nothing until one was picked; "先不用了", "先别记到白板",
"白板上有什么？", "收到" and a yes after a change of subject added nothing; a
message went to a workspace's Kanban once and the second try pointed at the
first; a board item went to a bot's own session; with Kanban removed the dialog
kept the reason and recorded nothing.

## Round 15: the hand-off you can see, to the place you chose

The round 14 report said the hand-off dialog was usable at 390. It was not: from
a board item or a thread the dialog opened under the group panel (a `Sheet` is
drawn above a dialog on purpose, so a `Select` inside a dialog can open its
picker), and only the title and the close button showed. The check then measured
the dialog's box, not whether a finger could reach its button.

- **Phone.** While any dialog is open the group panel is closed, and it reopens
  when the dialog closes, on the board or the thread it was on. This covers
  hand-off, Edit group, Dissolve and the owner's picture. The dialog's rows no
  longer squash when the text is long; the body scrolls. On a suggestion's
  message the row of message tools sits at the top, so it no longer covers the
  card's buttons.
- **One exact place.** The choice is pinned once the lists have loaded.
  Same-named workspaces show `parent/folder`; same-named sessions show workspace
  and branch, then the end of the id. A "Goes to" line names the place. A choice
  that leaves the list is not replaced: the dialog says it is gone and the button
  is off.
- **Sent is what was shown.** `bots.handOff` takes `seen`, the previewed text,
  and refuses with `CHANGED` when what it would send differs.
- **A nearly full board.** `takeOffer` adds what fits, returns
  `{ added, same, left }`, and leaves the lines that did not fit on the offer
  (`full`). Unticked lines are still dropped: keeping them would let a later
  "放呗" add what the owner had unticked.

Left out: a session being renamed is not a change (its id is the identity); a
"Handed to" link tells same-named workspaces apart only among the places this
group has sent to, with the full path as its tooltip.

Checked in a new sandbox with two real bots, at 390 by touch and at 1440: a
board item went to the second of two workspaces both named `shop` and only that
one got a card; a reply went to one of two sessions both titled "Fix checkout"
and only that session's history has it; a thread reply went to a member bot and
its session log starts with the previewed text; deleting the chosen session
mid-dialog sent nothing; renaming the group between reading and tapping was
refused, and the second tap sent the new text; at 98 of 100 a three-line
suggestion added two and kept one, which went on after one item was removed.

## Round 16: finding what was said last week

The story: a bot mentioned a number last week and the owner wants the sentence,
what was around it, and then to carry on. Before this the only way was **Load
earlier**, eight turns a click. A board item's source link to a message 1,480
turns back never arrived on `main`: it paged four times and stopped, with no
message.

- **No index.** A group is one small file per turn. `searchGroup` reads them
  newest first and stops at 20 hits or 120 ms, returning `next`; the client asks
  again from there. 1,500 turns take about 60 ms in one call. Nothing is built,
  kept or loaded until the panel is used, so opening a group costs what it did
  (10 ms median before and after, same script).
- **What is searched.** The owner's text and replies in state `done`, in the
  main chat and in threads. Not `partial` text, failures, or `why`. Every word
  of the query must be in one message; NFKC and lowercase on both sides.
- **Never "none" by default.** "No message contains" needs: scan reached turn
  1, no unreadable turn, no error. An unreadable turn file is counted
  (`unread`) and shown. A failed request keeps the hits and the date reached.
- **Jump, not page.** `bots.groupAround` returns six turns each side of a
  message, or the thread it is in. The chat shows that window (`usePeek`) in
  place of its own list and joins the live list when the window reaches the
  newest turn. Its own list, scroll position and drafts are untouched, so
  **Back to where you were** is exact.
- **Long threads.** A thread with 720 replies used to load 24 pages to reach an
  early one (2.4 s, 1,440 rows). `bots.groupThreadRead` takes `after`; the pane
  reads one page around the reply (0.25 s, 48 rows) and offers **Load later
  messages**.
- **Both ends.** `scanTurns` stepping forward from the last turn returned it
  again, and skipped unreadable turns in silence. It now clamps only when
  stepping back and hands every gap to the caller.

Left out: search across groups, ranking, fuzzy matching, and filters by person
or date. The excerpt in a result is cut by position in the folded text, so for
full-width text, where NFKC changes length, it can start a few characters off;
the match itself and the jump are exact. A window that does not reach the newest turn does not show new replies
until the owner goes back or loads forward; the typing strip still shows them
arriving.

Checked in a new sandbox on a 1,500-turn group with 20 known sentences (codes,
Chinese and English phrases, 1 to 1,498 turns deep, four in threads): at 1440
and at 390 by touch, 20 of 20 found as the first result and 20 of 20 on screen
after one tap; typing to result 284 ms median (250 ms of it is the typing
pause), tap to message 33 ms and 42 ms.

## Round 17: what became of it, from the message that sent it

The story: three days after handing a message to a Kanban card or a session,
the owner wants to know where it went and how it stands, from the group. On
`main` the **Handed to …** link opened the Kanban page on whichever workspace
it last showed, with no card open. Which link was pressed made no difference,
so with two workspaces both named `shop` and both holding a card #1 the owner
could not tell which card a link meant, or get back to the message.

- **A card before the jump.** The link opens `followUpDialog`
  (`bot-group-followup.tsx`): the target in full, when it was delivered, and
  the state read at that moment. One `issue.list` for that one workspace, or
  the session's row from the task list the app already holds. Opening a group
  reads neither: the pass in the sandbox counted zero `issue.*` requests on
  entry and one per look.
- **Delivered is not done.** The delivery time and the current state are two
  rows, and the note under them says so. The state is the card's column or the
  session's derived group; nothing from the session's transcript is read.
- **Looking is read-only.** No `handOff`, `issue.create`, `send` or `select`
  runs until the owner presses open. The task list and the board were
  byte-identical before and after looking.
- **Gone is said.** A deleted card, a workspace no longer in Rove, a removed
  Kanban mod and a deleted session each get a sentence and a disabled open
  button. An archived session is not gone: the card says archived, and open
  leads to the page that offers unarchive.
- **The exact place.** `kanbanFocus` (`ui.ts`) carries `{repo, issue}` to the
  Kanban page; `useCardFocus` switches to that board, then opens that card.
  Paths are compared without the `/private` prefix macOS adds.
- **And back.** `groupAt` carries the source to the group chat, which reuses
  round 16's `reveal` for a message (a thread reply opens its thread) and the
  board's mark for an item. The offer is a toast for 20 seconds, not a stack:
  after a reload the link in the group is the way back in, and it reads the
  state again.
- **Same-named sessions.** A link to a session whose title another session
  shares is labelled with its workspace and branch, by the picker's own
  `sessionLabels`, so two links under one reply read differently before a
  click.
- **Stacked links on a phone.** Two links under one item sat 18 px apart with
  a tap area 12 px larger on each side, so the centre of the first belonged to
  the second. They are now 30 px tall with a 2 px margin.

The same round closes a hole next to round 15's. When the owner tells a bot
to write on the board and the board has room for fewer lines than the bot
wrote, `applyBoard` returned the rest in `left` and `group-run.ts` dropped
it, while the bot's sentence could still say all were written. The reply now
keeps those lines as an offer marked `full`, the same one round 15 made for a
taken suggestion. `applyBoard` runs under the group lock and skips a line
already on the board, so two bots writing the same list, or the owner asking
twice, add nothing twice.

Not done: the follow-up card does not poll while open, and it does not show
a session's last message.

## Round 18: a waiting message shows where it was sent

Before this round the thread box never listed a waiting message: `ThreadPane` built its thread state without `queue`, and the composer drew the rows only when it was not in a thread. The main box listed every waiting message, including the ones sent from threads. A person who sent from a thread while a bot was replying saw nothing above the thread box and, on a phone, nothing at all until they went back to the main chat.

- Each box lists the messages whose `thread` equals its own (`undefined` for the main chat) and one line counting the unsent ones elsewhere. No new queue: the store, the cap of five and the order are unchanged.
- Edit is the single chat's edit: cancel on the server, then put the text, files and quote back into the same box. It is refused while the box holds a draft, a file or a reply, so nothing is overwritten. An edited message goes to the back.
- The cancel is a request, so the box can change before it answers. A second Edit pressed meanwhile is refused before anything is cancelled. Text typed meanwhile stays, under the restored text; files are appended. If a reply was picked meanwhile it is kept and a toast says the waiting message replied to a different one. Before this, two quick edits cancelled both messages and kept only the second, and typed text was overwritten.
- A cancel that fails with `Already sent` says the message was already sent or removed. Any other failure says it could not be removed and is still waiting. Neither clears the row before the server answers.
- A message held back because the members changed keeps the short tag **Not sent** and a line under the rows gives the reason. The longer tag pushed the message text out of a 300 px thread.

Measured in an isolated sandbox with three real bots, Chromium at 1440 and 390: a thread message waited above its thread box in both; after a reload each was still above its own box; an edited thread message was delivered once into the same thread; a removed one was not delivered; a reply with a file kept its quote and file through an edit. The held-back case was produced by writing the sandbox's `queue.json` with an older member list, then pressing **Send the waiting messages in order**: both messages were marked and no turn started. A failed cancel request other than `Already sent` was not produced in a browser. The edit race was produced in the demo by pressing two Edits and typing in one frame, not over a slow network; the reply-picked-meanwhile toast was not produced in a browser.

## Round 19: a Claude bot keeps one conversation per group

The owner's words: a bot in a group does not show the work it does with files; on the surface there is only chat. The owner asks, the bot lights up as working, says "I'll look into it", searches and writes files without anyone seeing, says something in between if it is worth knowing, then says it is done.

- Each group × Claude member runs one hidden headless session in the PTY host, key `<task>::grp-<group>`, cwd `bot-groups/<group>/<bot>/main`. It reuses the private chat's host, so approvals, questions, Stop, native resume and the process view work the same way. The sidebar, delivery checks, the activity observer and the row status all skip `grp-` tabs.
- The bridge never sends to that session. It appends a wake (`trigger`, `seq`, whether the owner named the bot) to `sessions/<task>.json` under the group lock, then opens the session if it is not running. The host watches the file and pulls the wakes after its kept mode is restored, so a bridge or daemon restart loses nothing. `groupRead` reopens a session for wakes still waiting after 30 s.
- A wake becomes one catch-up message: the public messages the bot has not heard, labelled `the owner (human)` or `<name> (bot)`, marked where the owner asks it or a peer names it. Its own posts, status lines and thread replies are left out. It keeps the last 40 plus every message that woke it; only what it was given counts as heard. The wakes and the heard list change in the same locked write that hands the text to the session, so a failed hand-off leaves both for the next try.
- Other engines' replies, the judge and search see a `chat` post as that bot (`from: @handle`), not as the owner. The session starts with the bot's own `--model`, and a model change reaches open group sessions too.
- The only way into the group is the in-process MCP tool `chat`. Each post re-reads the group and membership, so a dissolved group or a removed bot is refused. It is idempotent by run id + tool call id, not by text, so two identical messages both post. A peer named in `chat` is woken, five per owner message, counted in `wakes.json`.
- Typing is set when the `chat` tool block starts streaming and cleared before the post is written. The light comes from the live file's pid, so a dead session never shows as working.
- `turnEnd` posts one status line for an error (quota separated), a stop, or a named bot that stayed silent after one reminder.
- Before each pull the session takes the private chat's kept mode, so switching the private chat back to ask-first applies to group sessions that are already open. Write to a non-empty `MEMORY.md`/`SOUL.md` is denied by a PreToolUse hook; Edit's own stale-read check guards concurrent changes. A shell redirect into those files is not caught.

Measured in a throwaway sandbox with real Claude (Sonnet 5.5), Chromium at 1440 and 390: the owner's example posted three messages and nothing else; the process pane showed the tool calls live. Two groups and the private chat kept three codes apart; stopping one group left the other two running; restarting the bridge and then the daemon mid-run produced no duplicate, gap or stale light. Two identical `chat` calls both posted; a silent named bot was reminded once and then marked; a dissolved group refused a late post; an approval card appeared under the owner's message and a repeated answer was refused; a private switch to ask-first reached an open group session.

Cost on the same three messages, list prices with cache writes at 1.25× and reads at 0.1×, so estimates only: Sonnet old $0.205, new $0.147; Haiku old $0.056, new $0.072. The first messages were not equally warm (Sonnet old read 0 cached tokens and new 13,392; Haiku old 13,392 and new 0), so these differences are samples, not a long-run saving. Each group × member pays one session start of about 34k input tokens.

## Round 20: group tools, and one locked way to write memory

The owner's words: give a group bot the tools to look up the group, call a peer, use the board, share files, start work and check on it, without Rove posting task reports for it; changes to who is in the group stay the owner's.

- `rove api group-*` and `memory*` take identity from `verifiedSelfSession`: the hosted PTY session must be an ancestor of the CLI process, and its tab must be a `grp-<uuid>` tab whose group lists the bot that owns that task. Every call re-reads the group, so a removed bot or a dissolved group fails at once, and the private chat tab never counts as a group. `rove api add` from that session records `dispatcher.group`, which is what `group-tasks` filters on.
- History and search come from the same public view the catch-up uses (`group-public.ts`): turn text and finished replies, no status lines or decisions. `group-call` goes through `takeWakes`, so it and @names share the five wakes per owner message, and a call past the limit is reported, not queued.
- Files reach the group only as `files` on the `chat` tool. They must resolve inside the bot's group folder, and AGENTS.md, CLAUDE.md, dotfiles and symlinks leading out are refused; they are copied to the attachments folder, so the bot cannot change them after posting.
- `MEMORY.md` and `memory/<topic>.md` are written under one lock per bot home (`.files.lock`), shared with the panel's `bots.fileSave`. Append skips a line whose text is already there, bullet or not. A save checks the version (sha256 prefix) under the lock; on a mismatch the new text goes to a fresh `memory/conflicts/` file opened with `wx`, never over another. Symlinked memory files or folders are refused. The group hook now denies every Write or Edit to the memory files, pointing at the commands, and a full `SOUL.md` Write. A shell redirect still writes around the lock; that is accepted.

Measured in a throwaway sandbox with real Claude (Sonnet 5.5): a bot ran `group-info`, `group-board-add`, `group-call` (the peer woke and answered), `memory-add` twice (the second skipped), started a session with `rove api add` and read its result with `group-tasks`, and posted a PNG it drew, shown at 1440 and 390. The same commands run with a copied `ROVE_TASK_ID`/`ROVE_TAB_ID` from outside the session, and `group-info` from the bot's private chat, were refused. A direct Write to `MEMORY.md` was denied; a `memory-save` whose file changed during a 45 s sleep returned `MEMORY_CHANGED` and kept both texts. Two groups and the private chat kept three codes apart across a mid-run stop and a bridge restart. On the three benchmark messages, equally warm (both first calls read 13,392 cached tokens), the estimate went from $0.147 to $0.151: cache writes 21,114 → 21,564 tokens, cache reads 199,680 → 202,272, first visible reply 3.0 s → 2.9 s.

## Round 21: a working bot hears the group

The owner's words: a bot in the middle of a job should see that another bot has just said something in the group.

- A `PostToolUse` hook on the group session appends, to the result of a tool that succeeded and whose result shape can carry text, this group's public messages posted since the run began: not the bot's own, no status lines or threads, none already in `heard`. They go in with `updatedToolOutput` in the result's own shape (text, MCP content blocks, or Bash `stdout`); a result of any other shape takes nothing and the messages wait for the next tool. The note says they are group messages, not a request and no permission. `additionalContext` was tried first: Claude Code sends it as a separate system message after the tool result, which the local Magpie gateway drops, and the bot never saw it.
- They join `heard` in the same locked write, so parallel tool calls and the next catch-up never repeat them. Subagent calls (`agent_id` set) take nothing. After each check the hook moves its bound to the group's latest seq and keeps only turns still open, so a reply another engine appends to an older turn arrives too, and a check with nothing new reads only the group file.
- A message with a wake waiting for this bot is left to `takeWants`. The catch-up lists a message that wakes the bot even if a hook already showed it, so the "asks you" mark is never lost; replies inside that turn the bot already read are not repeated. Hooks only run during a run, so an idle session gets nothing, and no turn or wake is started or counted.
- `changeMemberSession` no longer rewrites the file when nothing changed, which also stops `takeWants` from waking its own watcher.

Measured with real Claude (Sonnet 5.5) in a throwaway sandbox: the owner first asked Ben by name to post a random code after 30 s, then asked Ada by name to run three 20 s sleeps and report what she knew. Ben's code did not name Ada, and Ada got no second owner turn while working. The code came back appended to the result of Ada's second sleep, and her report used it. Ada's session got one user turn, no wake was counted, and a code Ben posted in another group at the same time never reached her.

## Round 22: a bot named without @ decides for itself

The owner's words: a bot may answer when another bot mentions it without @; sometimes it will, sometimes not.

- `wakePeers` in the `chat` tool also looks for members named as a whole word in the plain text (`groupNamed`: code, links and quotes stripped, not after `@`, `/` or `.`, not inside a longer word, each member once). The author and members it @-named are left out; @ works as before.
- A named Claude member that is not working gets the same judge call as the old path's follow-up mentions: its own engine, no tools, `judgePrompt` with the post framed as another bot's message, not the owner's. Only a "speak" verdict wakes its session, with `called: false` and a "named you (not the owner, no @)" mark, so there is no reminder and no owner authority. A "no" starts nothing and lights nothing.
- The judge runs after the `chat` tool has returned, so the author keeps working. Before waking, Rove checks again that the bot is still a member, not working, has not heard that message and has no wake waiting for it, and takes one of the five wakes per owner message; with none left, no judge is called. A working member is skipped and gets the post through its tool results (round 21).
- Before and after the judge, the bot is read again: it must still have the group entry's task id and a session engine, and the group must still exist, so a bot rebuilt under the same id, switched engine or removed is not woken.

Measured with real Claude (Sonnet 5.5) in a throwaway sandbox, a fresh group per case. Ada posted "Ben, can your regression tests finish before Friday?" without @: Ben's no-tool judge said speak, his session started and answered 7 s after her post, one wake used. Ada posted "had coffee with Ben": Ben's judge said no; Ben got no session file, no wake and no session call. An @Ben post still woke Ben directly with no judge. A pair that kept @-naming each other stopped by itself after 3 of the 5 wakes.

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
