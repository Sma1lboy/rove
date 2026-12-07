import { displayEndpoint } from "@sma1lboy/rove-client/settings/model.ts"
import { readClassifierConfig } from "@sma1lboy/rove-core/engine/auto-routing-classifier.ts"
import {
  AUTO_ROUTING_TIERS,
  autoRoutingKey,
  describeTierBlock,
  readAutoRoutingTable,
  tierBlock,
} from "@sma1lboy/rove-core/engine/auto-routing.ts"
import { engineOfferable } from "@sma1lboy/rove-core/engine/engine-health.ts"
import { protocolSpec } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { secretStatus } from "@sma1lboy/rove-core/state/secrets.ts"
import { BridgeError } from "../protocol.ts"
import { oneOf } from "./args.ts"
import { type EngineDeps, engineIds, realDeps } from "./settings-engines.ts"
import { optModel } from "./tasks-shared.ts"
import type { OpTable } from "./types.ts"

const MODE_KEY = "autoRouting.classifier"
const ENDPOINT_KEY = "autoRouting.classifierEndpoint"
const CLASSIFIER_MODES = ["off", "jev", "custom"] as const

export type RoutingDeps = EngineDeps & { readonly secret: (name: string) => "env" | "file" | "none" }

const real: RoutingDeps = { ...realDeps, secret: (name) => secretStatus(name).source }

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")

async function pickable(deps: RoutingDeps, ids: readonly string[]) {
  return ids.map((id) => {
    const entry = protocolSpec(id)
    return {
      id,
      name: deps.engineName(id),
      effortLevels: entry.effortLevels ?? [],
      takesModel: Boolean(entry.modelArgv),
    }
  })
}

function classifierView(deps: RoutingDeps, state: Record<string, unknown>) {
  const get = (key: string) => state[key]
  const config = readClassifierConfig(get)
  const mode = config.mode.kind === "url" ? "custom" : config.mode.kind === "jev" ? "jev" : "off"
  const endpoint = displayEndpoint(config.mode.kind, str(state[MODE_KEY]), str(state[ENDPOINT_KEY]))
  let host = ""
  try {
    host = endpoint ? new URL(endpoint).host : ""
  } catch {
    host = ""
  }
  return {
    mode,
    endpointHost: host,
    canCustom:
      str(state[ENDPOINT_KEY]).length > 0 &&
      readClassifierConfig((k) => (k === MODE_KEY ? state[ENDPOINT_KEY] : state[k])).mode.kind === "url",
    threshold: config.threshold,
    keyConfigured: config.keyEnv !== undefined,
    keySource: config.keyEnv ? deps.secret(config.keyEnv) : "none",
    ...(config.keyEnv ? { keyEnv: config.keyEnv } : {}),
  }
}

export function createRoutingOps(deps: RoutingDeps): OpTable {
  return {
    "autoRouting.get": {
      kind: "read",
      destructive: false,
      wraps:
        "settings Auto routing section: readAutoRoutingTable + tierBlock over the engine statuses + readClassifierConfig",
      async run() {
        const state = deps.load()
        const ids = await engineIds(deps, state)
        const statuses = await deps.statuses(ids).catch(() => [])
        const table = readAutoRoutingTable((key) => state[key])
        const engineSet = new Set(ids)
        const off = Array.isArray(state.disabledEngineIds) ? state.disabledEngineIds : []
        const custom = Array.isArray(state.customEngineIds) ? state.customEngineIds : []
        const pinned = new Set(table ? AUTO_ROUTING_TIERS.map((tier) => table[tier].engine) : [])
        const offerable = ids.filter(
          (id) =>
            pinned.has(id) ||
            engineOfferable({
              installed: statuses.find((s) => s.vendor === id)?.binary?.found,
              custom: custom.includes(id),
              disabled: off.includes(id),
            }),
        )
        return {
          configured: table !== null,
          tiers: table
            ? AUTO_ROUTING_TIERS.map((tier) => {
                const target = table[tier]
                const block = tierBlock(target, {
                  engineIds: engineSet,
                  binaryFound: (engine) => statuses.find((s) => s.vendor === engine)?.binary?.found,
                  accountKind: (engine) => statuses.find((s) => s.vendor === engine)?.account?.kind ?? null,
                })
                return {
                  tier,
                  engine: target.engine,
                  engineName: deps.engineName(target.engine),
                  model: target.model ?? null,
                  effort: target.effort ?? null,
                  block: block ? describeTierBlock(block) : null,
                }
              })
            : [],
          engines: await pickable(deps, offerable),
          classifier: classifierView(deps, state),
        }
      },
    },
    "autoRouting.setTier": {
      kind: "write",
      destructive: true,
      wraps: "state.json autoRouting.<tier>.engine|model|effort, as the Auto routing row's engine picker",
      async run(args) {
        const tier = oneOf(args, "tier", AUTO_ROUTING_TIERS)
        const state = deps.load()
        const engines = await pickable(deps, await engineIds(deps, state))
        const engine = engines.find((e) => e.id === args.engine)
        if (!engine) throw new BridgeError("BAD_ARGS", "engine is not a listed engine")
        const custom = Array.isArray(state.customEngineIds) ? state.customEngineIds : []
        const statuses = await deps.statuses([engine.id]).catch(() => [])
        if (statuses[0]?.binary?.found === false && !custom.includes(engine.id)) {
          throw new BridgeError("BAD_ARGS", `${engine.id} is not installed`)
        }
        const model = optModel(args, "model") ?? ""
        if (model && !engine.takesModel) throw new BridgeError("BAD_ARGS", `${engine.id} takes no model`)
        const effort = typeof args.effort === "string" ? args.effort : ""
        if (effort && !engine.effortLevels.includes(effort)) {
          throw new BridgeError("BAD_ARGS", `effort must be one of ${engine.effortLevels.join("|") || "(none)"}`)
        }
        deps.update(() => ({
          [autoRoutingKey(tier, "engine")]: engine.id,
          [autoRoutingKey(tier, "model")]: model,
          [autoRoutingKey(tier, "effort")]: effort,
        }))
        return { tier, engine: engine.id, model: model || null, effort: effort || null }
      },
    },
    "autoRouting.setClassifier": {
      kind: "write",
      destructive: true,
      wraps: "state.json autoRouting.classifier: off | jev | the endpoint the TUI remembered (never a client-sent URL)",
      async run(args) {
        const mode = oneOf(args, "mode", CLASSIFIER_MODES)
        deps.update((fresh) => {
          if (mode === "custom") {
            if (!classifierView(deps, fresh).canCustom) {
              throw new BridgeError("BAD_ARGS", "no custom endpoint is remembered; set one in the TUI")
            }
            return { [MODE_KEY]: str(fresh[ENDPOINT_KEY]) }
          }
          const live = str(fresh[MODE_KEY])
          const remember = classifierView(deps, fresh).mode === "custom" && live ? { [ENDPOINT_KEY]: live } : {}
          return { ...remember, [MODE_KEY]: mode }
        })
        return { mode }
      },
    },
  }
}

export const routingOps: OpTable = createRoutingOps(real)
