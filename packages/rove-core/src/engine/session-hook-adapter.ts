import { existsSync } from "node:fs"
import { dirname } from "node:path"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { EngineSessionRef } from "./hook-adapter.ts"
import { JsonHookAdapter } from "./json-hook-adapter.ts"
import type { HookEditOutcome, HookEventSpec } from "./json-hooks.ts"

export function sessionStartOnly(matcher?: string): readonly HookEventSpec[] {
  return [{ event: "SessionStart", verb: "session-start", ...(matcher ? { matcher } : {}) }]
}

export abstract class SessionStartHookAdapter extends JsonHookAdapter {
  abstract override readonly vendor: VendorId

  protected installGuardDir(settingsFilePath: string): string {
    return dirname(settingsFilePath)
  }

  override async installActivityHooks(
    settingsFilePath: string,
    opts: { toolEvents?: boolean; quiet?: boolean } = {},
  ): Promise<HookEditOutcome> {
    if (!existsSync(this.installGuardDir(settingsFilePath))) return { ok: true }
    return super.installActivityHooks(settingsFilePath, opts)
  }

  override async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (!existsSync(settingsFilePath)) return
    await super.removeActivityHooks(settingsFilePath)
  }

  override sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    if (typeof payload.session_id !== "string" || !payload.session_id) return undefined
    return {
      sessionId: payload.session_id,
      ...(typeof payload.transcript_path === "string" && payload.transcript_path
        ? { transcriptPath: payload.transcript_path }
        : {}),
    }
  }
}
