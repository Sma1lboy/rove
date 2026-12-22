import { bypassFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { type ModEngine, readModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import { ACP_ENGINE_ENTRY } from "../core/builtin-engines.ts"
import {
  CONTRIB_ENGINE_IDS,
  type ContribEngineSpec,
  clearModEngines,
  registerModEngine,
} from "../core/contrib-engines.ts"
import { resetAvailableVendorsCache } from "./account-detect.ts"
import { listModelLines } from "./model-lists.ts"

function modModelCapabilities(engine: ModEngine): Pick<ContribEngineSpec, "modelArgv" | "listModels"> {
  const flag = engine.modelFlag
  const [bin, ...args] = engine.modelsCommand ?? []
  return {
    ...(flag ? { modelArgv: (base: readonly string[], model: string) => [...base, flag, model] } : {}),
    ...(bin ? { listModels: listModelLines(bin, args) } : {}),
  }
}

export function loadModEngines(homeDir?: string): readonly string[] {
  const registered: string[] = []
  try {
    for (const entry of loadModRegistry(homeDir).mods) {
      if (!entry.enabled) continue
      try {
        const { manifest } = readModManifest(entry.root)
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
          const ok = registerModEngine(engine.id, {
            ...acpBase,
            displayName: engine.name,
            defaultCommand: engine.command,
            ...(engine.processNames ? { processNames: engine.processNames } : {}),
            screenManifest: { rules: engine.rules },
            identity,
            ...(engine.firstMessageDelivery ? { firstMessageDelivery: engine.firstMessageDelivery } : {}),
            ...modModelCapabilities(engine),
            ...(engine.permissionBypassFlag ? { permissionBypass: bypassFlag(engine.permissionBypassFlag) } : {}),
          })
          if (ok) {
            registered.push(engine.id)
          } else {
            console.warn(
              `[rove] mod ${entry.id}: engine id \`${engine.id}\` shadows a built-in or shipped engine — skipped`,
            )
          }
        }
      } catch {}
    }
  } catch {}
  return registered
}

export function reloadModEngines(homeDir?: string): readonly string[] {
  clearModEngines()
  const registered = loadModEngines(homeDir)
  loadedOnce = registered
  resetAvailableVendorsCache()
  return registered
}

let loadedOnce: readonly string[] | undefined

export function ensureModEnginesLoaded(): readonly string[] {
  loadedOnce ??= loadModEngines()
  return loadedOnce
}

export function registeredEngineIds(): readonly string[] {
  return [...new Set([...CONTRIB_ENGINE_IDS, ...getCustomEngineIds(), ...ensureModEnginesLoaded()])]
}
