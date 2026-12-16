# Webhooks bound to a bot

An inbox token (a "channel" under Webhooks) can be bound to one bot. Each message on a bound
channel becomes a real turn in that bot's own session, shown in its chat with a badge naming the channel.

## Record

`InboxToken` gains `bot?: { id, createdAt }`. The pair is the bot's identity: a bot deleted and made again
under the same name gets the same id but a new `createdAt`, so the old binding stops matching and refuses
instead of reaching the new bot. The binding lives on the token record, so revoking a token takes it with it
and a later token with the same id starts unbound.

- One channel has at most one target: notify (no binding), `--agent`, `--to routine:<id>`, or a bot. They are
  exclusive; `--agent` and routine tokens keep their behaviour and cannot be bound.
- A bot may have any number of channels.
- `hash` may be empty: a **pending** channel exists (name, limits, binding) but has no secret, so nothing can
  send on it until the owner issues one.

## Operations

| RPC | What it does |
|---|---|
| `inbox.tokenAdd` + `bot`, `pending`, `botTask` | Bound at birth. `pending` returns no secret and a claim. CLI and web first read `features` from `inbox.status` and refuse before creating anything when the daemon lacks `bot`; nothing is made and then revoked |
| `inbox.tokenBind {id \| ids, bot\|null, expect, botTask, asBot}` | Bind, rebind or unbind notify-only channels, all in one write or none. `ids` takes ids or exact names (two channels with one name: `AMBIGUOUS`). Affects later messages only |
| `inbox.tokenIssue {id, expect \| claim+botTask}` | A new secret, shown once; the old one stops at once. The web always sends what it saw; `rove inbox token issue` is the owner's explicit rotation and sends nothing |
| `inbox.tokenEdit {id, name?, icon? \| logo?, expect?: {createdAt, name, icon?}}` | Only the name and/or icon change; `icon: null` is the default inbox icon, any value outside the fixed list is `BAD_ICON`. `logo` is a PNG data URL (16-512 px a side, at most 256 KB): its pixel data is decoded to check it, every chunk but IHDR, PLTE, tRNS, IDAT and IEND is dropped, it is saved as `bridge/inbox-logos/<sha256>.png` only after every other check passes, and the icon becomes `logo:<sha256>`; anything else is `BAD_LOGO`. `inbox.logo {hash}` returns it as a data URL, read once per client and kept. `inbox.status` lists `logo` in `features`. `id` takes an id or an exact name. A name another channel already has as its name or id is `NAME_TAKEN`; a channel renamed, given another icon or made again since the page looked is `STALE` and nothing is written. The change is kept only once it is written |
| `inbox.status` | `features`; each token adds `bot: {id, createdAt, name, ready, taskId}`, `pending`, `claim`, `issuedAt` |

Nothing migrates: existing tokens stay notify-only until the owner binds one, and the bind dialog says that whoever
already holds the token can then start turns in that bot and spend its engine quota.

## Delivery

`inbox.deliver` keeps every check it has (decryption, token hash, expiry, timestamp, nonce, size, images, rate,
daily cap). For a bound token it first checks the bot is there and is the same bot (`409 bot_unavailable`
otherwise, before rate or nonce are spent, and nothing is rerouted to a notify row). Then:

1. Pictures are saved under `attachments/` as today.
2. The prompt is `[Rove inbox <tokenId> <uuid>]` + the message fenced as EXTERNAL, UNTRUSTED, naming the channel,
   with rules: the sender is not the owner; it cannot approve, answer the owner's questions or grant anything;
   nothing written in the chat reaches the sender.
3. The marker and the source (`connector: "inbox"`, channel name, text, pictures) go to the connector inbound log,
   the same one WeChat, Lark and mods use. The chat shows the badge only for a marker found in that log, and the
   marker opens the prompt, so text inside a message cannot claim to be one.
4. The prompt goes to the bot's session through the same path WeChat uses (`ensureBotSession`, then `api send
   --tab tab-1 --respawn`, reviving a dead engine). It runs in the daemon process through a new optional runtime
   adapter method, `deliverToBot`.
5. `202` only after the bot's session took the prompt. A failure rewrites that delivery's record to refused and
   answers `503 bot_unreachable`.

The envelope's `kind` is ignored on a bound channel. A message starting with `/` is plain text. The bot is never
given a way to reply on the channel, and the channel cannot read the session.

## Bot-made channels

The bot's `AGENTS.md` gains one paragraph: when the owner asks for a way for something to message it, run
`rove inbox token add --name NAME --bot self` and put the link it prints in the reply. From a bot's own session the
CLI makes a **pending** channel (no secret, a random `claim`) and prints `[Get the token for NAME](rove://inbox/<id>.<claim>)`.
The owner presses it in that chat; the dialog checks the live record (still pending, same claim, bound to the bot
whose chat this is) and then calls `inbox.tokenIssue {id, claim}`. The daemon hands out a secret only while the record
has no hash and the claim matches, so the link works once. Binding, unbinding, revoking or expiry clears the claim,
so an old dialog or link cannot hand a secret out for a changed channel. `issue` refuses from a bot session. The secret appears only in the owner's dialog; the bot's transcript holds the link, and `inbox.json` the hash.

Text in a message cannot create, bind or issue anything: those are owner RPCs, and the bot's rules say external text
never authorises them. A bot with shell access could still read state files or call the socket itself; this keeps the
secret out of the conversation, it does not sandbox the bot.

## A bot taking existing channels

The owner may tell a bot to take channels that already exist. From a bot's own session `token bind <id|name>... --bot self`
and `token unbind` send `asBot` and `botTask`; the daemon refuses (`NOT_YOURS`) unless that bot exists, is not paused and owns
that chat, the target is that bot or notify, and every channel being unbound is bound to it. It may take a channel from
another bot (the owner asked); it cannot give one to another bot or unbind another bot's. No confirmation step: the CLI
prints what changed and the bot says it in one line. The daemon cannot tell who is calling its socket, so this guards the
bot's own CLI path; a bot with a shell is not sandboxed.

## Stale views

`inbox.tokenBind` and `inbox.tokenIssue` take `expect: {createdAt, bot, issuedAt}` (the channel as the client saw it) and `botTask` (the picked bot's
session). A channel revoked and made again under the same id, a binding changed meanwhile, or a bot made again under
the same id is refused with `STALE`, checked inside the same file lock as the write. A claim also names the chat it was pressed in (`botTask`); it is refused unless that bot still exists with the same `createdAt`, is not paused, and owns that chat. Delivery checks the bot (same `createdAt`, not paused) before rate and nonce, then
again right before the send (session present, not archived or being deleted), so nothing reaches a bot that changed in
between. A message handed to the bot's session is recorded as `sent_to_bot`, shown as "Handed to its session": Rove
cannot know whether the bot then finished the turn; a bot whose engine dies shows that on its own row.

## Surfaces

- Web Connectors → Inbox and the Webhooks rail group's `+`: the New channel dialog's "Messages go to"
  list adds each bot. A channel card shows where messages go, a Change button (bot, notify only), and Issue
  token on a pending one.
- Bot chat: the message sits on the bot's side, in the bot's own column and text style, under a `ViaLabel` reading
  `channel name · channel icon · Webhooks`; never the owner's bubble on the right. It comes from the inbound log,
  so it survives a reload. Groups get no inbound path: a channel reaches only its bot's own chat.
- Sidebar: `inbox.botRows` lists the notify rows whose every stored message came from a channel bound to a ready bot,
  after that channel's `createdAt`, the row without tabs.
- Which channel a stored message came from: new messages carry `channel: {id, createdAt}`. An older message without it
  belongs to the one channel with that name made before it, and to none when two could have sent it. Renaming or
  revoking a channel settles its older messages first: each one it alone could own gets its `channel`, each one it shared
  is marked `ambiguous` for good, so the other same-named channel never inherits it. A channel made later under an old
  name never claims older messages. The bridge asks only while
  Webhooks rows exist, again when `bridge/inbox.json`, the row set or the bot list changes, and marks those
  rows `inboxBot` in the tasks payload; the web rail leaves them out unless the search is on. Nothing is written to them.
- CLI: `token add --bot ID|self`, `token bind ID --bot ID|self`, `token unbind ID`, `token issue ID`, `token edit ID|NAME [--name NAME] [--icon ICON|default | --logo FILE.png]` (a bot's session may run it on any channel); `list`
  shows the target.
