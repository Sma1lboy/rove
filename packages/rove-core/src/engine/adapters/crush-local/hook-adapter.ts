import { join } from "node:path"
import { xdgConfigHome } from "../../core/vendor-home.ts"
import { FlatHookAdapter } from "../../hooks/flat-hook-adapter.ts"
import type { FlatHookFormat } from "../../hooks/flat-hooks.ts"
import type { HookEventSpec } from "../../hooks/json-hooks.ts"

export const CRUSH_HOOK_EVENT_MAP: readonly HookEventSpec[] = [
  { event: "SessionStart", verb: "session-start" },
  { event: "TurnStart", verb: "turn-start" },
  { event: "PermissionRequest", verb: "awaiting-input" },
  { event: "PermissionResult", verb: "turn-start" },
  { event: "Interrupt", verb: "turn-interrupted" },
  { event: "StopFailure", verb: "turn-failed" },
  { event: "TurnEnd", verb: "turn-complete" },
]

export function crushConfigDir(): string {
  return join(xdgConfigHome(), "crush")
}

export class CrushHookAdapter extends FlatHookAdapter {
  readonly vendor = "crush" as const
  protected readonly format: FlatHookFormat = { vendor: "crush", eventMap: CRUSH_HOOK_EVENT_MAP, unversioned: true }

  globalSettingsPath(): string {
    return join(crushConfigDir(), "crush.json")
  }
}
