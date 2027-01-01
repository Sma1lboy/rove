# Custom engines and protocols

Register any coding CLI as a custom engine and map it to a built-in, ACP, or generic protocol adapter.

![Protocol resolution matches a launch command to a preset or ACP adapter, checks wrappers for known binaries, or starts generic and upgrades in place](assets/sessions/engine-protocol-resolution.svg)

## Custom engines

Register any CLI under Settings → Engines → **+ Add engine** in the terminal UI, in the web and desktop app under **Custom…** below the list in Settings → Engines or under **More → Custom…** on the first page (the command, and if you like a name and an icon; it runs with the generic protocol, and a command whose program is not on that computer is refused), or in `state.json`:

```json
{
  "customEngineIds": ["aider"],
  "engineCommand.aider": "aider --model sonnet",
  "engineName.aider": "Aider",
  "engineProtocol.aider": "claude"
}
```

- Set `engineProtocol.<id>` to a built-in id (for wrappers or shims) to reuse its transcript reader, trust pre-answer, and delivery rules. A Claude wrapper that picks its own account [has a few limits](ENGINES-TRUST.md#claude-commands-that-switch-accounts).
- Set `"engineProtocol.<id>": "acp"` for any CLI speaking Agent Client Protocol (JSON-RPC 2.0 over stdio). Rove bridges it automatically with resume, OSC 7501 activity, and transcripts under `~/.rove/acp-sessions/`.
- Omit `engineProtocol.<id>` to run with the **generic** protocol (paste delivery, no history or trust pre-answer).
- Press `x` on an engine row in Settings to reset overrides or remove a custom engine.

## One CLI, several roles

Register the same CLI twice to give it a role only when you pick it. A Codex that only plans and dispatches:

```json
{
  "customEngineIds": ["codex-orchestrator"],
  "engineName.codex-orchestrator": "Codex orchestrator",
  "engineCommand.codex-orchestrator": "codex -m gpt-6.3-astra -c 'developer_instructions=\"Plan and review only, never edit files. Hand the edits to Claude Opus with rove api add --command claude --model claude-opus-5-5 --expect-report. Give it goals and acceptance criteria, not code.\"'",
  "engineProtocol.codex-orchestrator": "codex"
}
```

Start a session with **Codex orchestrator** when you want it to run the job; plain **Codex** keeps its default command. The role lives in the engine, so nothing goes into the repo's `AGENTS.md` or your global instructions. Don't put the role into the built-in Codex command, or every Codex session gets it.

## Engine presets and protocols

Rove separates **command** (what runs, such as `claude` or `codex --search`) from **protocol** (which adapter handles history, trust, and delivery).

Protocol resolution order:

1. If the command's first token matches a built-in, contrib, mod, or custom preset, use that preset's protocol.
2. Otherwise, check wrappers (such as `env FOO=1 claude` or `node …/codex.js`) for a known engine binary.
3. Otherwise start as **generic**. If a running generic tab later spawns a recognized built-in engine, Rove upgrades its protocol in place (and saves `engineProtocol.<id>` for custom presets).

Run `rove api engine-list` to inspect every preset's raw command and resolved protocol.
