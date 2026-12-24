import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import path from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { failureDetailFromPayload } from "../../core/failure-text.ts"
import { userHome } from "../../core/vendor-home.ts"
import { writeIfChanged } from "../../core/write-if-changed.ts"
import {
  type EngineHookAdapter,
  type EngineSessionRef,
  sessionIdRefFromPayload,
} from "../../hooks/hook-adapter-base.ts"
import type { HookEditOutcome } from "../../hooks/json-hooks.ts"
import { type VersionRunner, runVersionCommand } from "../../routing/version-command.ts"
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

export function opencodeTakesDefinition(versionOutput: string | null): boolean {
  const m = versionOutput && /(\d+)\.(\d+)\.(\d+)/.exec(versionOutput)
  if (!m) return true
  const [major, minor, patch] = m.slice(1).map(Number) as [number, number, number]
  return major > 1 || (major === 1 && (minor > 3 || (minor === 3 && patch >= 4)))
}

export class OpencodeFamilyHookAdapter implements EngineHookAdapter {
  readonly vendor: VendorId

  constructor(
    private readonly family: OpencodeFamilyVendor,
    private readonly runVersion: VersionRunner = runVersionCommand,
  ) {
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
    if (kind === "turn-failed") return failureDetailFromPayload(payload)
    if (kind === "awaiting-input") return { waiting: payload.waiting === "input" ? "input" : "permission" }
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionIdRefFromPayload(payload)
  }

  async installActivityHooks(settingsFilePath: string): Promise<HookEditOutcome> {
    const configDir = path.dirname(path.dirname(settingsFilePath))
    if (!existsSync(configDir)) return { ok: true }
    const definition =
      this.family === "opencode" && opencodeTakesDefinition(await this.runVersion("opencode", ["--version"]))
    const source = renderOpencodePluginSource({
      vendor: this.family,
      invocation: roveHookInvocation(),
      module: definition ? "definition" : "named",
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
