import { join } from "node:path"
import { userHome } from "../../core/vendor-home.ts"
import { ClaudeStyleHookAdapter, claudeStyleConfigDir } from "../../hooks/claude-style-hook-adapter.ts"
import type { HookEventSpec } from "../../hooks/json-hooks.ts"
import { CLAUDE_HOOK_EVENT_MAP } from "../claude-code-local/hook-adapter.ts"

export const QODERCLI_HOOK_EVENT_MAP: readonly HookEventSpec[] = CLAUDE_HOOK_EVENT_MAP.map((spec) => ({
  ...spec,
  matcher: spec.matcher ?? "*",
}))

export function qodercliSettingsPath(home: string = userHome()): string {
  return join(claudeStyleConfigDir("QODER_CONFIG_DIR", ".qoder", home), "settings.json")
}

export class QodercliHookAdapter extends ClaudeStyleHookAdapter {
  constructor() {
    super("qodercli", () => claudeStyleConfigDir("QODER_CONFIG_DIR", ".qoder"), QODERCLI_HOOK_EVENT_MAP)
  }
}
