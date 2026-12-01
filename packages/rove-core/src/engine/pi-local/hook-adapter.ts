import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import path from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { isTransientFailureText } from "../failure-text.ts"
import type { EngineHookAdapter, EngineSessionRef } from "../hook-adapter.ts"
import type { HookEditOutcome } from "../json-hooks.ts"
import { type VendorHomeDeps, vendorAgentDir } from "../vendor-home.ts"
import { writeIfChanged } from "../write-if-changed.ts"
import { renderPiExtensionSource } from "./extension-source.ts"

export type PiFamilyVendor = "pi" | "omp"

export const ACTIVITY_EXTENSION_FILE = "rove-activity.ts"

export function piExtensionsDir(vendor: PiFamilyVendor, deps?: VendorHomeDeps): string {
  return path.join(vendorAgentDir(vendor, deps), "extensions")
}

export function piActivityExtensionPath(vendor: PiFamilyVendor, deps?: VendorHomeDeps): string {
  return path.join(piExtensionsDir(vendor, deps), ACTIVITY_EXTENSION_FILE)
}

function piFailureDetail(payload: Record<string, unknown>): EngineActivityDetail {
  const raw = typeof payload.error_message === "string" ? payload.error_message : ""
  const message = raw.toLowerCase()
  const note = raw ? raw.slice(0, 200) : undefined
  const failure: NonNullable<EngineActivityDetail["failure"]> = (() => {
    if (/insufficient|credit|billing|payment required|\b402\b|quota exceeded|out of credits/.test(message)) {
      return "billing"
    }
    if (/rate.?limit|too many requests|\b429\b|overloaded|capacity/.test(message)) return "rate_limit"
    if (isTransientFailureText(message)) return "transient"
    return "other"
  })()
  return { failure, ...(note ? { note } : {}) }
}

export class PiFamilyHookAdapter implements EngineHookAdapter {
  readonly vendor: VendorId

  constructor(private readonly family: PiFamilyVendor) {
    this.vendor = family
  }

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return piActivityExtensionPath(this.family)
  }

  activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    if (kind === "turn-failed") return piFailureDetail(payload)
    if (kind === "awaiting-input") return { waiting: payload.waiting === "input" ? "input" : "permission" }
    if (kind === "tool-pre" || kind === "tool-post" || kind === "tool-failed") {
      const name = typeof payload.tool_name === "string" ? payload.tool_name : undefined
      return { tool: { ...(name ? { name } : {}) } }
    }
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = typeof payload.session_id === "string" ? payload.session_id : undefined
    if (!sessionId) return undefined
    const transcriptPath = typeof payload.transcript_path === "string" ? payload.transcript_path : undefined
    return { sessionId, ...(transcriptPath ? { transcriptPath } : {}) }
  }

  async installActivityHooks(settingsFilePath: string, opts: { toolEvents?: boolean } = {}): Promise<HookEditOutcome> {
    const agentDir = path.dirname(path.dirname(settingsFilePath))
    if (!existsSync(agentDir)) return { ok: true }
    const source = renderPiExtensionSource({
      vendor: this.family,
      invocation: roveHookInvocation(),
      toolEvents: opts.toolEvents ?? false,
    })
    await writeIfChanged(settingsFilePath, source)
    return { ok: true }
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    try {
      await rm(settingsFilePath, { force: true })
    } catch {}
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}
