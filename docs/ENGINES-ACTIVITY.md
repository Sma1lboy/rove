# Activity badges

Sidebar badges show **working**, **done**, or **needs input** automatically using engine hooks, OSC 7501 terminal reports, or screen rules:

![Engine hooks, OSC 7501 escape sequences, and attached TUI screen rules all feed the daemon to update sidebar activity badges](assets/sessions/engine-activity.svg)

- **Full badges (hooks):** `claude`, `kimi`, `omp`, `opencode`, `kilo`, `mastracode`.
- **Codex:** reports working and done once you approve Rove's hooks in Codex via `/hooks`. Codex has no needs-input hook; it reports approval prompts, and their answer, through OSC 7501. Claude does the same alongside its hooks.
- **Screen-based engines:** `copilot`, `bob`, `pi` (for modals), and most contrib engines rely on screen rules while a TUI tab is attached (within 6 s). A prompt on screen shows needs input even while a hook still says working; a done, error or limit report from a hook wins.
- **Amp:** Rove's plugin in `~/.config/amp/plugins/` reports working and done; needs input still comes from the screen, since Amp's plugin API has no permission event.
- **Hermes:** requires enabling `rove-agent-state` in `~/.hermes/config.yaml` if Rove cannot edit it automatically (`rove doctor` reports this).
- **OSC 7501:** any CLI can emit `ESC ] 7501 ; state=working|blocked|done|idle|error|clear ST` to update badges even without an attached TUI.
- **Background shells:** when a Claude Code turn ends with a background shell still running, the session shows done, with a note such as "1 shell still running". It shows working again when that shell's result starts a new turn.

Check hook and agent-skill status in Settings → Engines or `rove doctor`. Install or refresh the bundled Rove skill for every installed engine with `rove skill install`.
