# Activity badges

Sidebar badges show **working**, **done**, or **needs input** automatically using engine hooks, OSC 7501 terminal reports, or screen rules:

![Engine hooks, OSC 7501 escape sequences, and attached TUI screen rules all feed the daemon to update sidebar activity badges](assets/sessions/engine-activity.svg)

- **Full badges (hooks and plugins):** `claude`, `kimi`, `omp`, `mastracode` (hooks), and `opencode`, `kilo` (plugins with screen rules).
- **Codex:** reports working and done once you approve Rove's hooks in Codex via `/hooks`. Codex has no needs-input hook; it reports approval prompts, their answer, and failed turns through OSC 7501, and Rove takes the reason for a failure (signed out, usage limit) from Codex's own session log. Claude reports its prompts and their answer the same way alongside its hooks.
- **Screen-based engines:** `copilot`, `bob`, `pi` (for modals), and most contrib engines rely on screen rules. An attached TUI tab reads the screen within 6 s; with none attached the daemon reads it itself, every 10 s while any client is connected and every 60 s otherwise. A prompt on screen shows needs input even while a hook still says working; a done, error or limit report from a hook wins.
- **Amp:** Rove's plugin in `~/.config/amp/plugins/` reports working and done; needs input still comes from the screen, since Amp's plugin API has no permission event.
- **Hermes:** requires enabling `rove-agent-state` in `~/.hermes/config.yaml` if Rove cannot edit it automatically (`rove doctor` reports this).
- **OSC 7501:** any CLI can emit `ESC ] 7501 ; state=working|blocked|done|idle|error|clear ST` to update badges even without an attached TUI.
- **Several agents in one session:** while the terminal reports that a prompt is open, a hook from another subagent cannot turn the session back to working or done. Needs input stays until the terminal says the prompt is gone. When only hooks report the prompt (Claude Code with `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`, Kimi, OpenCode), Rove reads the screen before a hook may end the wait, and clears the mark within 10 s of the prompt leaving the screen while a client is connected (60 s otherwise). It never reads Claude's screen for a prompt Claude has not announced.
- **Split panes:** an engine you start in a split pane marks its tab, the Inbox and the dispatching session when it waits for you, through OSC 7501 or its screen rules. Working and done are not tracked there, and the tab's own engine still takes messages. Claude Code with `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` gives no signal in a split pane.
- **Background shells:** when a Claude Code turn ends with a background shell still running, the session shows done, with a note such as "1 shell still running". It shows working again when that shell's result starts a new turn. Before archiving, Rove also checks for background commands that Claude Code still has running. An Antigravity bot shows done the same way once its reply is written, while the command, or a timer it set, goes on. For other engines, Codex included, their logs do not say whether one is still running, and Rove reports that as unknown instead of none.

Check hook and agent-skill status in Settings → Engines or `rove doctor`. Rove installs and updates both by itself ([details](CONFIGURATION-INTEGRATIONS.md#what-rove-adds-to-your-engines)).
