import { join } from "node:path"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { userHome } from "../../core/vendor-home.ts"
import { FlatHookAdapter } from "../../hooks/flat-hook-adapter.ts"
import { type FlatHookFormat, mergeFlatHooks, parseFlatHooks } from "../../hooks/flat-hooks.ts"
import type { HookEventSpec, HookSettingsParse } from "../../hooks/json-hooks.ts"

export const MASTRACODE_HOOK_EVENT_MAP: readonly HookEventSpec[] = [
  { event: "SessionStart", verb: "session-start" },
  { event: "UserPromptSubmit", verb: "turn-start" },
  { event: "AgentStart", verb: "turn-start" },
  { event: "PermissionRequest", verb: "awaiting-input" },
  { event: "PermissionResult", verb: "turn-start" },
  { event: "Interrupt", verb: "turn-interrupted" },
  { event: "AgentEnd", verb: "turn-complete" },
  { event: "Stop", verb: "turn-complete" },
]

const MASTRACODE_FORMAT: FlatHookFormat = {
  vendor: "mastracode",
  eventMap: MASTRACODE_HOOK_EVENT_MAP,
  withType: true,
}

export function mastracodeHooksPath(home: string = userHome()): string {
  return join(home, ".mastracode", "hooks.json")
}

export function mergeMastracodeHooks(
  current: Record<string, unknown>,
  install: boolean,
  inv: readonly string[] = roveHookInvocation(),
): Record<string, unknown> {
  return mergeFlatHooks(MASTRACODE_FORMAT, current, install, inv)
}

export function parseMastracodeHooks(raw: string | undefined): HookSettingsParse {
  return parseFlatHooks(raw)
}

export class MastracodeHookAdapter extends FlatHookAdapter {
  readonly vendor = "mastracode" as const
  protected readonly format = MASTRACODE_FORMAT

  globalSettingsPath(): string {
    return mastracodeHooksPath()
  }
}
