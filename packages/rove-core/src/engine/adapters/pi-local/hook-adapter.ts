import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import path from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { failureDetailFromPayload } from "../../core/failure-text.ts"
import { type VendorHomeDeps, vendorAgentDir } from "../../core/vendor-home.ts"
import { writeIfChanged } from "../../core/write-if-changed.ts"
import { type EngineHookAdapter, type EngineSessionRef, sessionRefFromPayload } from "../../hooks/hook-adapter-base.ts"
import type { HookEditOutcome } from "../../hooks/json-hooks.ts"
import { renderPiExtensionSource } from "./extension-source.ts"

export type PiFamilyVendor = "pi" | "omp"

export const ACTIVITY_EXTENSION_FILE = "rove-activity.ts"

const OMP_CHILD_TRANSCRIPT = /[/\\]\d{4}-\d\d-\d\dT[\d-]+Z_[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}[/\\].+\.jsonl$/i

export function piExtensionsDir(vendor: PiFamilyVendor, deps?: VendorHomeDeps): string {
  return path.join(vendorAgentDir(vendor, deps), "extensions")
}

export function piActivityExtensionPath(vendor: PiFamilyVendor, deps?: VendorHomeDeps): string {
  return path.join(piExtensionsDir(vendor, deps), ACTIVITY_EXTENSION_FILE)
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
    if (kind === "turn-failed") return failureDetailFromPayload(payload)
    if (kind === "awaiting-input") return { waiting: payload.waiting === "input" ? "input" : "permission" }
    if (kind === "tool-pre" || kind === "tool-post" || kind === "tool-failed") {
      const name = typeof payload.tool_name === "string" ? payload.tool_name : undefined
      return { tool: { ...(name ? { name } : {}) } }
    }
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionRefFromPayload(payload)
  }

  isUnattendedSession(_env: NodeJS.ProcessEnv, payload?: Record<string, unknown>): boolean {
    const file = payload?.transcript_path
    return this.family === "omp" && typeof file === "string" && OMP_CHILD_TRANSCRIPT.test(file)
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
