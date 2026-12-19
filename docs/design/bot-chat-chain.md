# One bot chat across engine switches

A bot's chat outlives its engine. Switching Claude → Codex → Claude is one conversation on screen, while each engine keeps its own native session.

## The record

`<bot home>/chat-chain.json` keeps, per task and tab, a chain of segments. Each segment names the engine, its protocol, the native session id, and the byte positions in that session's transcript where the segment starts and ends. No message text is stored. Earlier chains (after `/clear`, or when an earlier conversation is resumed) are kept in `past`, up to 30.

- An engine switch closes the current segment at the transcript's current size and appends one for the new engine. A segment that never got a session id is dropped.
- Going back to an engine this chain used resumes the newest segment of that engine, if the engine can resume and, for the Claude protocol, `magpie-sessions.json` says which of Claude and Magpie owns the id. The new segment starts where the old one ended, so its earlier part is not shown twice.
- A different session id on the same engine means `/clear`: the chain is archived and a new one starts.
- Writes take the bot's `.chain.lock` (the same pid-stamped lockfile as the other bot stores, so a lock left by a writer that died is taken over at once) and replace the file atomically. Reading the chat never writes: `read-output` derives the current segment's session id in memory.

## Reading

`read-output` for a bot tab walks the chain from the newest segment backward, filling one page across segments with the existing windowed reader (4 MB read budget per page). Message indexes are `segment × 2^40 + byte offset`, so the web sorts them in order. Cursors carry the segment number; a cursor whose segment's session changed returns `SOURCE_CHANGED`, and the feed reloads the latest page.

## Handoff

A switch leaves a pending handoff: an id, the engine it came from, the segments the new engine hasn't seen, and whether the target was resumed. Nothing is sent at switch time.

- The headless host attaches it to the first message the bot gets, whatever its source, as `<rove-handoff id="…">…</rove-handoff id="…">` before the text. Read paths strip the block, so it never shows in the chat, the sidebar or a later handoff.
- The text is `buildHandoffPrompt` with bot wording. It reads the covered segments newest first under one 4 MB budget, keeps about 8,000 characters, drops check-ins and `[quiet]` replies, and labels connector, peer, inbox and mod messages as relayed rather than the owner's. It gives the newest transcript path only when readable, and says timers and background jobs of the old process stopped.
- It is claimed once per turn and consumed when the engine streams real output for it. A failed send or a turn that ends in error leaves it pending for the next message. If preparing it fails, that message is not sent and the host says so. After a restart, a handoff marked sent is consumed only if its id is found in the current session's transcript.

## Switching

`bots.setEngine` and `bots.resumeSession` run one switch at a time per chat. A busy bot (working, check-in, open question, compacting) is refused unless Stop was pressed or its process is gone; a stopped engine that doesn't exit is killed. A session is resumed only if its transcript is still in the bot home. After the new engine starts, the engine itself must report the resumed session id (written to its live file), not the id Rove passed it. Claude and Magpie report it from the `SessionStart` hook event the CLI emits about half a second after it starts, before any message: a bot resume adds a no-op `SessionStart` hook through the SDK flag settings so the event always fires, and no model request is made. Other engines report it when their resume call answers. An engine that opens another session instead, or exits, fails the switch. On any failure the old tab fields, engine, model and chain are restored, and the old engine must come back on its old session the same way, or the error says it didn't.

## Earlier conversations

`bots.sessions` lists the bot home's sessions per protocol, newest 30, reading only each transcript's first and last 512 KB. A Claude-protocol file is listed only if its first user or assistant record for that id, outside a sidechain, has the bot home as `cwd`. Claude vs Magpie comes from the chain record, else `magpie-sessions.json`; an unreadable file makes them `ambiguous`. A Magpie session's model must be one Magpie still offers.
