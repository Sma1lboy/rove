import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import path from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { failureDetailFromPayload } from "../../core/failure-text.ts"
import { xdgConfigHome } from "../../core/vendor-home.ts"
import { writeIfChanged } from "../../core/write-if-changed.ts"
import {
  type EngineHookAdapter,
  type EngineSessionRef,
  sessionIdRefFromPayload,
} from "../../hooks/hook-adapter-base.ts"
import type { HookEditOutcome } from "../../hooks/json-hooks.ts"
import { renderAmpPluginSource } from "./plugin-source.ts"

export function ampConfigDir(): string {
  return path.join(xdgConfigHome(), "amp")
}

export function ampPluginPath(configDir: string = ampConfigDir()): string {
  return path.join(configDir, "plugins", "rove-agent-state.ts")
}

export class AmpHookAdapter implements EngineHookAdapter {
  readonly vendor = "amp" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return ampPluginPath()
  }

  activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    return kind === "turn-failed" ? failureDetailFromPayload(payload) : undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionIdRefFromPayload(payload)
  }

  async installActivityHooks(settingsFilePath: string): Promise<HookEditOutcome> {
    if (!existsSync(path.dirname(path.dirname(settingsFilePath)))) return { ok: true }
    await writeIfChanged(
      settingsFilePath,
      renderAmpPluginSource({ vendor: this.vendor, invocation: roveHookInvocation() }),
    )
    return { ok: true }
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    await rm(settingsFilePath, { force: true }).catch(() => {})
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}
