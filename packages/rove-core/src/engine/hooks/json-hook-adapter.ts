import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { updateSharedJson } from "../core/shared-config-write.ts"
import type { EngineHookAdapter, EngineSessionRef } from "./hook-adapter.ts"
import {
  GATED_TOOL_VERBS,
  type HookEditOutcome,
  type HookEventSpec,
  type HookSettingsParse,
  removeWorktreeWatchHook as dropWorktreeWatchHook,
  mergeActivityHooks,
  parseHookSettings,
  roveHookArgs,
} from "./json-hooks.ts"

export async function editJsonSettings(
  settingsFilePath: string,
  transform: (current: Record<string, unknown>) => Record<string, unknown>,
  parse: (raw: string | undefined) => HookSettingsParse = parseHookSettings,
): Promise<HookEditOutcome> {
  let rejected: string | undefined
  try {
    await updateSharedJson(
      settingsFilePath,
      (raw) => {
        const parsed = parse(raw)
        if (parsed.ok) return parsed.doc
        rejected = parsed.reason
        return undefined
      },
      (current) => {
        const next = transform(current)
        const json = JSON.stringify(next, null, 2)
        return json === JSON.stringify(current, null, 2) ? undefined : `${json}\n`
      },
    )
  } catch (err) {
    return { ok: false, file: settingsFilePath, reason: err instanceof Error ? err.message : String(err) }
  }
  if (rejected !== undefined) return { ok: false, file: settingsFilePath, reason: rejected }
  return { ok: true }
}

export abstract class JsonHookAdapter implements EngineHookAdapter {
  abstract readonly vendor: VendorId
  protected abstract readonly eventMap: readonly HookEventSpec[]
  abstract globalSettingsPath(): string

  supportsHooks(): boolean {
    return true
  }

  activityDetailFromPayload(
    _kind: EngineActivityKind,
    _payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    return undefined
  }

  sessionFromPayload(_payload: Record<string, unknown>): EngineSessionRef | undefined {
    return undefined
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(_settingsFilePath: string): Promise<void> {}

  protected keepsLines(_current: Record<string, unknown>): boolean {
    return false
  }

  protected gatedVerbs(): ReadonlySet<string> {
    return GATED_TOOL_VERBS
  }

  async installActivityHooks(
    settingsFilePath: string,
    opts: { toolEvents?: boolean; quiet?: boolean } = {},
  ): Promise<HookEditOutcome> {
    const gated = this.gatedVerbs()
    const outcome = await editJsonSettings(settingsFilePath, (cur) =>
      mergeActivityHooks(cur, true, this.eventMap, undefined, {
        extraArgs: roveHookArgs(this.vendor),
        plain: this.keepsLines(cur),
        buildFilter: (spec) => opts.toolEvents === true || !gated.has(spec.verb),
      }),
    )
    if (!outcome.ok && !opts.quiet) {
      process.stderr.write(`[rove hooks] ${this.vendor}: skipped ${outcome.file}: ${outcome.reason}\n`)
    }
    return outcome
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    await editJsonSettings(settingsFilePath, (cur) => mergeActivityHooks(cur, false, this.eventMap))
  }

  async removeWorktreeWatchHook(settingsFilePath: string): Promise<void> {
    await editJsonSettings(settingsFilePath, dropWorktreeWatchHook)
  }

  hookConfigRefusal(raw: string): string | undefined {
    const parsed = parseHookSettings(raw)
    return parsed.ok ? undefined : parsed.reason
  }
}
