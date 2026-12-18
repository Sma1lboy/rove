import { join } from "node:path"
import { vendorConfigHome } from "../../core/vendor-home.ts"
import { FlatHookAdapter } from "../../hooks/flat-hook-adapter.ts"
import { type FlatHookFormat, mergeFlatHooks } from "../../hooks/flat-hooks.ts"
import { type EngineSessionRef, firstNonEmptyString } from "../../hooks/hook-adapter-base.ts"
import type { HookEventSpec } from "../../hooks/json-hooks.ts"

export const COPILOT_HOOK_EVENT_MAP: readonly HookEventSpec[] = [{ event: "SessionStart", verb: "session-start" }]

const COPILOT_FORMAT: FlatHookFormat = { vendor: "copilot", eventMap: COPILOT_HOOK_EVENT_MAP, withType: true }

export function copilotSettingsPath(): string {
  return join(vendorConfigHome("copilot"), "settings.json")
}

export function mergeCopilotHooks(
  current: Record<string, unknown>,
  install: boolean,
  inv?: readonly string[],
): Record<string, unknown> {
  return mergeFlatHooks(COPILOT_FORMAT, current, install, inv)
}

export class CopilotHookAdapter extends FlatHookAdapter {
  readonly vendor = "copilot" as const
  protected readonly format = COPILOT_FORMAT

  globalSettingsPath(): string {
    return copilotSettingsPath()
  }

  override sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = firstNonEmptyString(payload.session_id, payload.sessionId)
    if (!sessionId) return undefined
    const transcriptPath = firstNonEmptyString(payload.transcript_path)
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }
}
