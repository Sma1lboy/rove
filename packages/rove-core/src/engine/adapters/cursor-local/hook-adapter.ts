import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import type { EngineActivityDetail } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { userHome } from "../../core/vendor-home.ts"
import { type FlatHookFormat, mergeFlatHooks, parseFlatHooks } from "../../hooks/flat-hooks.ts"
import { type EngineHookAdapter, type EngineSessionRef, firstNonEmptyString } from "../../hooks/hook-adapter-base.ts"
import { editJsonSettings } from "../../hooks/json-hook-adapter.ts"
import type { HookEditOutcome, HookEventSpec, HookSettingsParse } from "../../hooks/json-hooks.ts"

export const CURSOR_HOOK_EVENT_MAP: readonly HookEventSpec[] = [{ event: "sessionStart", verb: "session-start" }]

const CURSOR_FORMAT: FlatHookFormat = { vendor: "cursor", eventMap: CURSOR_HOOK_EVENT_MAP }

export function cursorHooksPath(home: string = userHome()): string {
  const override = process.env.CURSOR_CONFIG_DIR?.trim()
  return join(override || join(home, ".cursor"), "hooks.json")
}

export function parseCursorHooks(raw: string | undefined): HookSettingsParse {
  return parseFlatHooks(raw)
}

export function mergeCursorHooks(
  current: Record<string, unknown>,
  install: boolean,
  inv: readonly string[] = roveHookInvocation(),
): Record<string, unknown> {
  return mergeFlatHooks(CURSOR_FORMAT, current, install, inv)
}

export class CursorHookAdapter implements EngineHookAdapter {
  readonly vendor = "cursor" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return cursorHooksPath()
  }

  activityDetailFromPayload(): EngineActivityDetail | undefined {
    return undefined
  }

  cwdFromPayload(payload: Record<string, unknown>): string | undefined {
    const roots = payload.workspace_roots
    return Array.isArray(roots) ? firstNonEmptyString(...roots) : undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = firstNonEmptyString(payload.session_id, payload.conversation_id)
    if (!sessionId) return undefined
    const transcriptPath = firstNonEmptyString(payload.transcript_path)
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }

  async installActivityHooks(settingsFilePath: string, opts: { quiet?: boolean } = {}): Promise<HookEditOutcome> {
    if (!existsSync(dirname(settingsFilePath))) return { ok: true }
    const outcome = await editJsonSettings(settingsFilePath, (cur) => mergeCursorHooks(cur, true), parseCursorHooks)
    if (!outcome.ok && !opts.quiet) {
      process.stderr.write(`[rove hooks] cursor: skipped ${outcome.file}: ${outcome.reason}\n`)
    }
    return outcome
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (!existsSync(settingsFilePath)) return
    await editJsonSettings(settingsFilePath, (cur) => mergeCursorHooks(cur, false), parseCursorHooks)
  }

  hookConfigRefusal(raw: string): string | undefined {
    const parsed = parseCursorHooks(raw)
    return parsed.ok ? undefined : parsed.reason
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}
