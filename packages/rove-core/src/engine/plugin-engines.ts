import { bypassFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos.ts"
import { type PluginEngine, readPluginManifest } from "@sma1lboy/rove-daemon/plugins/manifest"
import { loadPluginRegistry } from "@sma1lboy/rove-daemon/plugins/registry"
import { resetAvailableVendorsCache } from "./account-detect.ts"
import { ACP_PROTOCOL } from "./acp-local/adapter.ts"
import { ACP_ENGINE_ENTRY } from "./builtin-engines.ts"
import {
  CONTRIB_ENGINE_IDS,
  type ContribEngineSpec,
  clearPluginEngines,
  registerPluginEngine,
} from "./contrib-engines.ts"
import { listModelLines } from "./model-lists.ts"

function pluginModelCapabilities(engine: PluginEngine): Pick<ContribEngineSpec, "modelArgv" | "listModels"> {
  const flag = engine.modelFlag
  const [bin, ...args] = engine.modelsCommand ?? []
  return {
    ...(flag ? { modelArgv: (base: readonly string[], model: string) => [...base, flag, model] } : {}),
    ...(bin ? { listModels: listModelLines(bin, args) } : {}),
  }
}

export function loadPluginEngines(homeDir?: string): readonly string[] {
  const registered: string[] = []
  try {
    for (const entry of loadPluginRegistry(homeDir).plugins) {
      if (!entry.enabled) continue
      try {
        const { manifest } = readPluginManifest(entry.root)
        for (const engine of manifest.engines) {
          const identity = {
            shortName: engine.identity?.shortName ?? engine.name,
          }
          const acpBase =
            engine.protocol === ACP_PROTOCOL
              ? {
                  history: ACP_ENGINE_ENTRY.history,
                  createTurnDetector: ACP_ENGINE_ENTRY.createTurnDetector,
                  capabilities: ACP_ENGINE_ENTRY.capabilities,
                  hostedStartArgv: ACP_ENGINE_ENTRY.hostedStartArgv,
                  permissionBypass: ACP_ENGINE_ENTRY.permissionBypass,
                  firstMessageArgv: ACP_ENGINE_ENTRY.firstMessageArgv,
                  sessionIdentity: ACP_ENGINE_ENTRY.sessionIdentity,
                }
              : {}
          const ok = registerPluginEngine(engine.id, {
            ...acpBase,
            displayName: engine.name,
            defaultCommand: engine.command,
            ...(engine.processNames ? { processNames: engine.processNames } : {}),
            screenManifest: { rules: engine.rules },
            identity,
            ...(engine.firstMessageDelivery ? { firstMessageDelivery: engine.firstMessageDelivery } : {}),
            ...pluginModelCapabilities(engine),
            ...(engine.permissionBypassFlag ? { permissionBypass: bypassFlag(engine.permissionBypassFlag) } : {}),
          })
          if (ok) {
            registered.push(engine.id)
          } else {
            console.warn(
              `[rove] plugin ${entry.id}: engine id \`${engine.id}\` shadows a built-in or shipped engine — skipped`,
            )
          }
        }
      } catch {}
    }
  } catch {}
  return registered
}

export function reloadPluginEngines(homeDir?: string): readonly string[] {
  clearPluginEngines()
  const registered = loadPluginEngines(homeDir)
  loadedOnce = registered
  resetAvailableVendorsCache()
  return registered
}

let loadedOnce: readonly string[] | undefined

export function ensurePluginEnginesLoaded(): readonly string[] {
  loadedOnce ??= loadPluginEngines()
  return loadedOnce
}

export function registeredEngineIds(): readonly string[] {
  return [...new Set([...CONTRIB_ENGINE_IDS, ...getCustomEngineIds(), ...ensurePluginEnginesLoaded()])]
}
