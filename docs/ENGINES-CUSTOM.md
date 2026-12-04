# Custom engines and protocols

Register any coding CLI as a custom engine and map it to a built-in, ACP, or generic protocol adapter.

![Protocol resolution matches a launch command to a preset or ACP adapter, checks wrappers for known binaries, or starts generic and upgrades in place](assets/sessions/engine-protocol-resolution.svg)

## Custom engines

Register any CLI under Settings → Engines → **+ Add engine**, or in `state.json`:

```json
{
  "customEngineIds": ["aider"],
  "engineCommand.aider": "aider --model sonnet",
  "engineName.aider": "Aider",
  "engineProtocol.aider": "claude"
}
```

- Set `engineProtocol.<id>` to a built-in id (for wrappers or shims) to reuse its transcript reader, trust pre-answer, and delivery rules.
- Set `"engineProtocol.<id>": "acp"` for any CLI speaking Agent Client Protocol (JSON-RPC 2.0 over stdio). Rove bridges it automatically with resume, OSC 7501 activity, and transcripts under `~/.rove/acp-sessions/`.
- Omit `engineProtocol.<id>` to run with the **generic** protocol (paste delivery, no history or trust pre-answer).
- Press `x` on an engine row in Settings to reset overrides or remove a custom engine.

## Engine presets and protocols

Rove separates **command** (what runs, such as `claude` or `codex --search`) from **protocol** (which adapter handles history, trust, and delivery).

Protocol resolution order:

1. If the command's first token matches a built-in, contrib, plugin, or custom preset, use that preset's protocol.
2. Otherwise, check wrappers (such as `env FOO=1 claude` or `node …/codex.js`) for a known engine binary.
3. Otherwise start as **generic**. If a running generic tab later spawns a recognized built-in engine, Rove upgrades its protocol in place (and saves `engineProtocol.<id>` for custom presets).

Run `rove api engine-list` to inspect every preset's raw command and resolved protocol.
