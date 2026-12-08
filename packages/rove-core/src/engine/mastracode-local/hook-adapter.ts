import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { type FlatHookFormat, mergeFlatHooks, parseFlatHooks } from "../flat-hooks.ts"
import type { EngineHookAdapter, EngineSessionRef } from "../hook-adapter.ts"
import { editJsonSettings } from "../json-hook-adapter.ts"
import type { HookEditOutcome, HookEventSpec, HookSettingsParse } from "../json-hooks.ts"
import { userHome } from "../vendor-home.ts"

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

export class MastracodeHookAdapter implements EngineHookAdapter {
  readonly vendor = "mastracode" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return mastracodeHooksPath()
  }

  activityDetailFromPayload(kind: EngineActivityKind): EngineActivityDetail | undefined {
    return kind === "awaiting-input" ? { waiting: "permission" } : undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    if (typeof payload.session_id !== "string" || !payload.session_id) return undefined
    return {
      sessionId: payload.session_id,
      ...(typeof payload.transcript_path === "string" && payload.transcript_path
        ? { transcriptPath: payload.transcript_path }
        : {}),
    }
  }

  async installActivityHooks(settingsFilePath: string, opts: { quiet?: boolean } = {}): Promise<HookEditOutcome> {
    if (!existsSync(dirname(settingsFilePath))) return { ok: true }
    const outcome = await editJsonSettings(
      settingsFilePath,
      (cur) => mergeMastracodeHooks(cur, true),
      parseMastracodeHooks,
    )
    if (!outcome.ok && !opts.quiet) {
      process.stderr.write(`[rove hooks] mastracode: skipped ${outcome.file}: ${outcome.reason}\n`)
    }
    return outcome
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (!existsSync(settingsFilePath)) return
    await editJsonSettings(settingsFilePath, (cur) => mergeMastracodeHooks(cur, false), parseMastracodeHooks)
  }

  hookConfigRefusal(raw: string): string | undefined {
    const parsed = parseMastracodeHooks(raw)
    return parsed.ok ? undefined : parsed.reason
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}

export function parseMastracodeHooks(raw: string | undefined): HookSettingsParse {
  return parseFlatHooks(raw)
}
