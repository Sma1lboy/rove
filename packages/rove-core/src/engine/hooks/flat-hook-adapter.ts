import { existsSync } from "node:fs"
import { dirname } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type FlatHookFormat, mergeFlatHooks, parseFlatHooks } from "./flat-hooks.ts"
import { type EngineHookAdapter, type EngineSessionRef, sessionRefFromPayload } from "./hook-adapter-base.ts"
import { editJsonSettings } from "./json-hook-adapter.ts"
import type { HookEditOutcome } from "./json-hooks.ts"

export abstract class FlatHookAdapter implements EngineHookAdapter {
  abstract readonly vendor: VendorId
  protected abstract readonly format: FlatHookFormat
  abstract globalSettingsPath(): string

  supportsHooks(): boolean {
    return true
  }

  activityDetailFromPayload(kind: EngineActivityKind): EngineActivityDetail | undefined {
    return kind === "awaiting-input" ? { waiting: "permission" } : undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionRefFromPayload(payload)
  }

  async installActivityHooks(settingsFilePath: string, opts: { quiet?: boolean } = {}): Promise<HookEditOutcome> {
    if (!existsSync(dirname(settingsFilePath))) return { ok: true }
    const outcome = await editJsonSettings(
      settingsFilePath,
      (cur) => mergeFlatHooks(this.format, cur, true),
      parseFlatHooks,
    )
    if (!outcome.ok && !opts.quiet) {
      process.stderr.write(`[rove hooks] ${this.vendor}: skipped ${outcome.file}: ${outcome.reason}\n`)
    }
    return outcome
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (!existsSync(settingsFilePath)) return
    await editJsonSettings(settingsFilePath, (cur) => mergeFlatHooks(this.format, cur, false), parseFlatHooks)
  }

  hookConfigRefusal(raw: string): string | undefined {
    const parsed = parseFlatHooks(raw)
    return parsed.ok ? undefined : parsed.reason
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}
