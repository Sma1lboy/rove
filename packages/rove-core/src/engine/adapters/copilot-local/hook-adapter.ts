import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import type { EngineActivityDetail } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { vendorConfigHome } from "../../core/vendor-home.ts"
import { type FlatHookFormat, mergeFlatHooks, parseFlatHooks } from "../../hooks/flat-hooks.ts"
import { type EngineHookAdapter, type EngineSessionRef, firstNonEmptyString } from "../../hooks/hook-adapter-base.ts"
import { editJsonSettings } from "../../hooks/json-hook-adapter.ts"
import type { HookEditOutcome, HookEventSpec, HookSettingsParse } from "../../hooks/json-hooks.ts"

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

export class CopilotHookAdapter implements EngineHookAdapter {
  readonly vendor = "copilot" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return copilotSettingsPath()
  }

  activityDetailFromPayload(): EngineActivityDetail | undefined {
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = firstNonEmptyString(payload.session_id, payload.sessionId)
    if (!sessionId) return undefined
    const transcriptPath = firstNonEmptyString(payload.transcript_path)
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }

  async installActivityHooks(settingsFilePath: string, opts: { quiet?: boolean } = {}): Promise<HookEditOutcome> {
    if (!existsSync(dirname(settingsFilePath))) return { ok: true }
    const outcome = await editJsonSettings(settingsFilePath, (cur) => mergeCopilotHooks(cur, true), parseFlatHooks)
    if (!outcome.ok && !opts.quiet) {
      process.stderr.write(`[rove hooks] copilot: skipped ${outcome.file}: ${outcome.reason}\n`)
    }
    return outcome
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (!existsSync(settingsFilePath)) return
    await editJsonSettings(settingsFilePath, (cur) => mergeCopilotHooks(cur, false), parseFlatHooks)
  }

  hookConfigRefusal(raw: string): string | undefined {
    const parsed: HookSettingsParse = parseFlatHooks(raw)
    return parsed.ok ? undefined : parsed.reason
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}
