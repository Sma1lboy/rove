import { join } from "node:path"
import { CLAUDE_HOOK_EVENT_MAP } from "../claude-code-local/hook-adapter.ts"
import { ClaudeStyleHookAdapter, claudeStyleConfigDir } from "../claude-style-hook-adapter.ts"
import type { HookEventSpec } from "../json-hooks.ts"
import { userHome } from "../vendor-home.ts"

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
