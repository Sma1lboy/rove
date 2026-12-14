# Bot groups: @ gets an answer, the rest join when it is theirs

Status: accepted, being built in the PR that adds this page.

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
