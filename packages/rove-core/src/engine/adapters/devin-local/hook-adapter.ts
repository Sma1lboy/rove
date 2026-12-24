import { join } from "node:path"
import { userHome } from "../../core/vendor-home.ts"
import type { HookEventSpec } from "../../hooks/json-hooks.ts"
import { SessionStartHookAdapter } from "../../hooks/session-hook-adapter.ts"

export const DEVIN_HOOK_EVENT_MAP: readonly HookEventSpec[] = [
  { event: "SessionStart", verb: "session-start" },
  { event: "UserPromptSubmit", verb: "turn-start" },
  { event: "PermissionRequest", verb: "awaiting-input" },
  { event: "Stop", verb: "turn-complete" },
]

export function devinSettingsPath(home: string = userHome()): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim()
  return join(xdg || join(home, ".config"), "devin", "config.json")
}

export class DevinHookAdapter extends SessionStartHookAdapter {
  readonly vendor = "devin" as const
  protected readonly eventMap = DEVIN_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return devinSettingsPath()
  }
}
