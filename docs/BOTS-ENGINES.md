# Headless engines and endpoints

A bot runs Claude Code, Codex, or Antigravity without a terminal screen. Rove reads replies, tool calls, and questions as structured data, so Chat streams text smoothly and shows permission or choice prompts as clickable cards.

![Bots run Claude, Codex, or Antigravity without a terminal screen and keep SOUL.md and MEMORY.md when you switch engines](assets/automation/bots-engines.svg)

**New bots start in Bypass permissions** so they do not stall waiting for approval. Click the mode chip in Chat at any time to switch to a stricter mode.

## Supported engines

Only engines with a headless protocol can run a bot; any other `--engine` fails with `BAD_BOT`.

```bash
rove bot create "Butler" --engine codex
rove bot create "Scout" --engine antigravity
```

| Engine | Flag | Protocol | Chat modes | Sign-in |
| --- | --- | --- | --- | --- |
| Claude Code (default) | `--engine claude` | Claude Agent SDK | Ask first, Accept edits, Plan, Auto, Bypass permissions | Claude Code sign-in or custom endpoint |
| Codex | `--engine codex` | `codex app-server` | Ask first, Auto (sandboxed), Bypass permissions | Codex sign-in and `~/.codex/config.toml` |
| Antigravity | `--engine antigravity` | `agy acp` | Ask first, Accept edits, Auto, Plan, Bypass permissions | `agy` sign-in |

With the **Magpie** mod on (**Mods**), an existing bot's engine menu also offers **Magpie**: Claude Code on a model from [Magpie](https://usemagpie.ai) on this computer. It is picked in the menu, not with `--engine`, and leaves Claude's sign-in and endpoint as they are ([Bots on Magpie](BOTS-MAGPIE.md)).

While a command runs, its row in Chat shows how long it has run. With Claude Code and Codex, open the row to see the last lines the command has printed so far; Antigravity reports output only when the command ends.

Your existing login, settings, hooks, skills, and instruction files apply as usual. Click **Stop** in Chat to interrupt a turn. The bot's **Terminal** tab shows the same conversation as plain text (`Esc` interrupts, a number answers a question).

## Switch engine, model, or reset chat

Click the engine and model chip next to the mode chip in Chat. It opens the engine list, with Model and Effort under it:

- **Switch model or effort:** press **Apply**. The next message uses it.
- **Switch engine:** moves the bot to another installed headless engine when you press **Switch to …**. It stays the same chat: the earlier messages stay on screen above the new ones, and the bot's next message (from you, a connector, a routine, a check-in or another session) carries a handoff of the recent conversation to the new engine. Switching sends nothing by itself. Going back to an engine this chat used before resumes that engine's own session and hands over only what was said since. An engine that can't resume safely starts a new session with the handoff and says it was not resumed. Timers and background jobs the old engine started stop with it. `SOUL.md`, `MEMORY.md`, and the bot's home directory stay unchanged.
- **Busy bot:** while the bot works, runs a check-in or waits on a question, switching is refused. Click **Stop** in Chat, or **Stop what it is doing** in the engine menu, then switch. After Stop the switch goes ahead even if the engine never answers; Rove ends its process.
- **Earlier conversations:** lists this bot's earlier sessions from its home, newest first, with the engine, time and last line. Picking one resumes it on the engine it ran on, after you confirm. The chat you leave is added to the list. A session Rove can't place (Claude or Magpie unclear), whose Magpie model is unknown or gone, or on an engine that can't resume, is shown greyed out with the reason.
- **Clear conversation:** type `/clear` to start an empty chat on the same engine while keeping `SOUL.md` and `MEMORY.md`. Only `/clear` starts a new chat; the one before it goes to Earlier conversations.
- If a switch fails to start the new engine, Rove puts the old engine, model and session back. If that also fails, the error says so; try again.

How the chat is recorded and handed over: [One bot chat across engine switches](design/bot-chat-chain.md).

Legacy bots created on **Claude (headless)** migrate to `claude` automatically the next time their session opens and keep their conversation.

## Custom endpoint for Claude bots

By default, Claude bots use the account Claude Code is signed in to. To route Claude bots through your own Anthropic-compatible gateway:

1. Open **Settings → Engines → Claude bots**.
2. Enter **Endpoint** (`bots.baseUrl`), **Key** (stored in Rove's secrets file as `ROVE_BOT_AUTH_TOKEN`), and an optional **Model** (`bots.model`).
3. Leave **Endpoint** empty (or click **Clear**) to return to Claude Code's sign-in and remove the saved key.

Running bots pick up endpoint changes the next time their engine starts. Codex and Antigravity bots always use their own sign-in.

## See also

- [Bots overview](BOTS.md)
- [Engines](ENGINES.md)
- [Configuration reference](CONFIGURATION-REFERENCE.md#bots)
