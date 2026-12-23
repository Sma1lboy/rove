import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import path from "node:path"
import type { EngineActivityDetail } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { updateSharedJson } from "../../core/shared-config-write.ts"
import { userHome } from "../../core/vendor-home.ts"
import { writeIfChanged } from "../../core/write-if-changed.ts"
import {
  type EngineHookAdapter,
  type EngineSessionRef,
  sessionIdRefFromPayload,
} from "../../hooks/hook-adapter-base.ts"
import type { HookEditOutcome } from "../../hooks/json-hooks.ts"
import { HERMES_PLUGIN_NAME, setHermesPluginEnabled } from "./config-yaml.ts"
import { HERMES_PLUGIN_MANIFEST, renderHermesPluginSource } from "./plugin-source.ts"

export function hermesConfigDir(home: string = userHome()): string {
  return path.join(home, ".hermes")
}

export function hermesConfigPath(home: string = userHome()): string {
  return path.join(hermesConfigDir(home), "config.yaml")
}

export function hermesPluginDir(home: string = userHome()): string {
  return path.join(hermesConfigDir(home), "plugins", HERMES_PLUGIN_NAME)
}

export class HermesHookAdapter implements EngineHookAdapter {
  readonly vendor = "hermes" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return hermesConfigPath()
  }

  hookSourcePath(): string {
    return path.join(hermesPluginDir(), "__init__.py")
  }

  activityDetailFromPayload(): EngineActivityDetail | undefined {
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionIdRefFromPayload(payload)
  }

  async installActivityHooks(settingsFilePath: string, opts: { quiet?: boolean } = {}): Promise<HookEditOutcome> {
    const configDir = path.dirname(settingsFilePath)
    if (!existsSync(configDir)) return { ok: true }

    const pluginDir = path.join(configDir, "plugins", HERMES_PLUGIN_NAME)
    await writeIfChanged(path.join(pluginDir, "plugin.yaml"), HERMES_PLUGIN_MANIFEST)
    await writeIfChanged(
      path.join(pluginDir, "__init__.py"),
      renderHermesPluginSource({ vendor: this.vendor, invocation: roveHookInvocation() }),
    )

    const outcome = await this.editConfig(settingsFilePath, true)
    if (!outcome.ok && !opts.quiet) {
      process.stderr.write(`[rove hooks] hermes: skipped ${outcome.file}: ${outcome.reason}\n`)
    }
    return outcome
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (existsSync(settingsFilePath)) await this.editConfig(settingsFilePath, false)
    try {
      await rm(path.join(path.dirname(settingsFilePath), "plugins", HERMES_PLUGIN_NAME), {
        recursive: true,
        force: true,
      })
    } catch {}
  }

  hookConfigRefusal(raw: string): string | undefined {
    const edit = setHermesPluginEnabled(raw, true)
    return edit.ok ? undefined : edit.reason
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}

  private async editConfig(file: string, enabled: boolean): Promise<HookEditOutcome> {
    let rejected: string | undefined
    try {
      await updateSharedJson(
        file,
        (raw) => ({ raw: raw ?? "" }),
        (doc) => {
          const raw = String(doc.raw ?? "")
          const edit = setHermesPluginEnabled(raw, enabled)
          if (!edit.ok) {
            rejected = edit.reason
            return undefined
          }
          return edit.content === raw ? undefined : edit.content
        },
      )
    } catch (err) {
      return { ok: false, file, reason: err instanceof Error ? err.message : String(err) }
    }
    if (rejected !== undefined) return { ok: false, file, reason: rejected }
    return { ok: true }
  }
}
