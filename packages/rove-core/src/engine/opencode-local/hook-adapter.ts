import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import path from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { isTransientFailureText } from "../failure-text.ts"
import type { EngineHookAdapter, EngineSessionRef } from "../hook-adapter.ts"
import type { HookEditOutcome } from "../json-hooks.ts"
import { userHome } from "../vendor-home.ts"
import { writeIfChanged } from "../write-if-changed.ts"
import { renderOpencodePluginSource } from "./plugin-source.ts"

export type OpencodeFamilyVendor = "opencode" | "kilo"

const ACTIVITY_PLUGIN_FILE = "rove-agent-state.js"

const FAMILY_DIRS: Readonly<Record<OpencodeFamilyVendor, { readonly configDir: string; readonly pluginDir: string }>> =
  {
    opencode: { configDir: "opencode", pluginDir: "plugins" },
    kilo: { configDir: "kilo", pluginDir: "plugin" },
  }

export function opencodeFamilyConfigDir(vendor: OpencodeFamilyVendor, home: string = userHome()): string {
  return path.join(home, ".config", FAMILY_DIRS[vendor].configDir)
}

export function opencodeFamilyPluginPath(vendor: OpencodeFamilyVendor, home: string = userHome()): string {
  return path.join(opencodeFamilyConfigDir(vendor, home), FAMILY_DIRS[vendor].pluginDir, ACTIVITY_PLUGIN_FILE)
}

function opencodeFailureDetail(payload: Record<string, unknown>): EngineActivityDetail {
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

export class OpencodeFamilyHookAdapter implements EngineHookAdapter {
  readonly vendor: VendorId

  constructor(private readonly family: OpencodeFamilyVendor) {
    this.vendor = family
  }

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return opencodeFamilyPluginPath(this.family)
  }

  activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    if (kind === "turn-failed") return opencodeFailureDetail(payload)
    if (kind === "awaiting-input") return { waiting: payload.waiting === "input" ? "input" : "permission" }
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    const sessionId = typeof payload.session_id === "string" ? payload.session_id : undefined
    return sessionId ? { sessionId } : undefined
  }

  async installActivityHooks(settingsFilePath: string): Promise<HookEditOutcome> {
    const configDir = path.dirname(path.dirname(settingsFilePath))
    if (!existsSync(configDir)) return { ok: true }
    const source = renderOpencodePluginSource({ vendor: this.family, invocation: roveHookInvocation() })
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
