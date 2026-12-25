# Magpie as a bot engine

A bot can run on **Magpie**: Claude Code stays the harness (tools, permissions, transcript, resume), and its model requests go to the Magpie gateway on this machine, which serves every model the person has turned on in Magpie (`provider/model` ids and routing groups). It is picked in the bot composer's engine panel, next to Claude, Codex and Antigravity.

## Mod or built in

Magpie is a **first-party mod** (`magpie`, beside Kanban and Issues): off by default, switched on in **Mods** (web/desktop) or with `rove mod install magpie`. The switch is the only part that is a mod. The route itself is in Rove's source, because a third-party `[[engines]]` mod contributes a CLI for the terminal, not a bot runner, and letting any mod put environment variables or credentials into a bot's engine would hand that power to unsandboxed code. So:

- the mod being installed decides whether Magpie is offered to bots;
- what a Magpie bot sends, where, and with which key is fixed in `packages/rove-core/src/engine/magpie-bot.ts`.

## Identity

- The engine id is `rove.magpie` (the mod id stays `magpie`); the namespace keeps a custom engine or profile someone already named `magpie` theirs. An engine you added yourself named `rove.magpie` also keeps that id.
- The bot record says `engine: "rove.magpie"` and `model: "<Magpie id>"`.
- Its session runs `rove _headless rove.magpie`; the task's vendor/protocol stays `claude`, so history, hooks, the transcript, permission modes and resume are Claude Code's.
- `engineEntry("rove.magpie")` is Claude's entry with the name Magpie and a headless runner that wraps Claude's. It is not in `engines.list`, so New session, routing and the terminal never offer it.
- Group chats run the same runner (`_bot-group-reply rove.magpie <model>`).

## Models

- The panel's model list shows `GET /v1/models` (chat models only), live, each call: `display_name` with the full id under it, searchable, because a pool has a hundred entries.
- Picking Magpie shows that list on the same panel, and nothing can be applied until a model is picked; one button switches the engine and sets the model. There is no hidden default: a Magpie bot with no model, or with a model no longer in the catalog, refuses the turn and says which; it never falls back to Claude's default or another model.
- Claude Code's own background calls (small/fast model, `opus`/`sonnet`/`haiku` aliases) are pointed at the same id, so nothing in the session leaves the picked route. A model change restarts the session on the same conversation so those follow.

## Relation to existing settings

- **Plain Claude bots** are untouched: they keep the bot endpoint setting (`bots.baseUrl`), engine profiles, the person's `~/.claude/settings.json` env, and their own model.
- **A Magpie bot ignores** the bot endpoint setting and any Anthropic endpoint or key in the environment or in Claude's settings: they are overridden for that one child process (flag settings, which outrank user settings) and never forwarded.
- Engine profiles and `state.json` are not written. Nothing in Magpie's config is written.
- Switching Claude ↔ Magpie is an engine switch like any other: the bot's chat continues, the new engine gets a handoff on its next message, and switching back resumes that engine's own session id. The other engine's model is not carried over (a Claude model id means nothing to Magpie and the reverse). Resuming an earlier Magpie session uses the model recorded for it in the bot's chat record, only if Magpie still offers it; a recorded model that is gone blocks the resume. Only a session with no record (from before the record existed) falls back to the model its transcript names, again only if offered. It never takes the first catalog model or the current one. A kept Magpie resume checks the route and starts Claude on it at launch, before any message, so Claude itself reports the resumed session id and the switch can confirm it; nothing is sent to the model. When Magpie is off or down at that point, the switch fails and is rolled back. A resume the ownership guard drops reports nothing and the switch fails rather than opening a new session.
- Both run Claude Code, so a stale `--resume` could carry one provider's conversation to the other. The bot home keeps `magpie-sessions.json`, the session ids started on Magpie, written before the session starts and replaced atomically. A Magpie run resumes only an id in that list, otherwise it starts a fresh one; a Claude run drops a resume whose id is in that list. If the file can't be read or parsed, ownership is unknown: Claude drops the resume and Magpie refuses the turn. A bot that never used Magpie has no file and keeps its Claude conversations.
- The context-window probe (a plain Claude `count_tokens` call) is skipped for Magpie bots.

## Install, offline, recovery

- Not installed: Magpie is not offered. A bot already on Magpie keeps showing Magpie and refuses turns ("the Magpie mod is off"); it does not move to Claude.
- Installed, gateway down: Magpie stays in the menu marked unavailable, with no model list; picking it explains why. A Magpie bot's turn ends with "Magpie isn't running on this computer" and no request goes anywhere. The runner checks again on the next message, so starting Magpie is enough to recover.
- Gateway refuses (a key policy, a model it won't serve): its error is shown as the turn's error; Rove does not retry another way.

## Credentials and routing boundary

- **Where:** port from `addr` in Magpie's `gateway.json` (only the port; the host is always `127.0.0.1`), its `pid` must be alive, and `GET /api/hello` must answer `{"name":"magpie"}`. Redirects are refused; anything else is unavailable. No other host or port is ever used.
- **What Rove reads:** `gateway.json` (address and pid). Never Magpie's keys, accounts, settings or logs.
- **What Rove sends:** the documented loopback app key `magpie-rove` (`Authorization: Bearer magpie-rove`), which names the calls as Rove in Magpie's Usage. The child process has `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, cloud-provider switches and custom headers removed, so Claude Code cannot fall back to the person's Claude login or another vendor key.
- **What Rove never does:** start, stop or configure Magpie; call a vendor directly; use a subscription token.

## Not covered

- The terminal UI has no bot composer, so Magpie is not listed there; `rove mod install magpie` works from the shell.
- A gateway that moves port during a session is picked up when the session restarts.
