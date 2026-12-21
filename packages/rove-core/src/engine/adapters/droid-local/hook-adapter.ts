import { join } from "node:path"
import { userHome } from "../../core/vendor-home.ts"
import { ClaudeStyleHookAdapter } from "../../hooks/claude-style-hook-adapter.ts"
import { CLAUDE_HOOK_EVENT_MAP } from "../claude-code-local/hook-config.ts"

const DROID_SUPPORTED_EVENTS = new Set([
  "PreToolUse",
  "PostToolUse",
  "Notification",
  "UserPromptSubmit",
  "Stop",
  "SubagentStop",
  "PreCompact",
  "SessionStart",
  "SessionEnd",
])

export const DROID_HOOK_EVENT_MAP = CLAUDE_HOOK_EVENT_MAP.filter((e) => DROID_SUPPORTED_EVENTS.has(e.event))

export function droidSettingsPath(home: string = userHome()): string {
  return join(home, ".factory", "settings.json")
}

export class DroidHookAdapter extends ClaudeStyleHookAdapter {
  constructor() {
    super("droid", () => join(userHome(), ".factory"), DROID_HOOK_EVENT_MAP)
  }
}
