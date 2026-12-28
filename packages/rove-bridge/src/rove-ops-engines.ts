import { describePreset, listEnginePresets } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { type EngineIcon, engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { engineOfferable } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { registeredEngineIds } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { hasEngineInput } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { inEngineOrder } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { loadStateFile, nonEmptyStrings } from "@sma1lboy/rove-core/state/store.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { EngineIdentityRow } from "./feeds/task-rows.ts"
import type { BridgeApi } from "./ops/types.ts"

export interface EngineRow {
  readonly id: string
  readonly name: string
  readonly command: string
  readonly protocol: string
  readonly builtin: boolean
  readonly enabled: boolean
  readonly installed?: boolean
  readonly models?: ReadonlyArray<{ readonly id: string; readonly label?: string }> | null
  readonly effortLevels?: readonly string[]
  readonly acceptsModel?: boolean
  readonly readsDraft?: boolean
  readonly ready?: boolean
  readonly icon?: EngineIcon & { readonly image?: string }
}

export interface EngineQueryOptions {
  readonly fresh?: boolean
  readonly maxAgeMs?: number
  readonly all?: boolean
}

const ENGINE_CACHE_MS = 60_000

export function knownEngineRows(): readonly EngineIdentityRow[] {
  const presets = [...listEnginePresets()]
  const seen = new Set(presets.map((p) => p.id))
  for (const id of registeredEngineIds()) {
    if (!seen.has(id)) presets.push(describePreset(id))
  }
  return presets
}

type RawEngineRow = Omit<EngineRow, "enabled">

function withState(rows: readonly RawEngineRow[]): readonly EngineRow[] {
  const state = loadStateFile()
  const off = nonEmptyStrings(state.disabledEngineIds)
  const custom = nonEmptyStrings(state.customEngineIds)
  const order = nonEmptyStrings(state.engineOrder)
  return inEngineOrder(rows, order, (row) => row.id).map((row) => {
    const image = state[`engineIcon.${row.id}`]
    const icon = typeof image === "string" ? { viewBox: row.icon?.viewBox ?? "0 0 14 14", paths: [], image } : row.icon
    const enabled = engineOfferable({
      installed: row.installed,
      custom: custom.includes(row.id),
      disabled: off.includes(row.id),
    })
    return { ...row, enabled, ...(icon ? { icon } : {}) }
  })
}

export function createEngineCache(api: BridgeApi, probeStatus: (id: VendorId) => Promise<EngineStatus | null>) {
  let engineCache: { at: number; freshAt: number; engines: readonly RawEngineRow[] } | null = null
  let engineLoad: { fresh: boolean; promise: Promise<readonly RawEngineRow[]> } | null = null

  const probed = async (row: EngineIdentityRow & Pick<RawEngineRow, "models">): Promise<RawEngineRow> => {
    const { id, name, command, protocol, builtin, models } = row
    const status = await probeStatus(id as VendorId)
    return {
      id,
      name,
      command,
      protocol,
      builtin,
      models: models ?? null,
      effortLevels: [...(engineEntry(protocol).effortLevels ?? [])],
      acceptsModel: engineEntry(protocol).modelArgv !== undefined,
      readsDraft: hasEngineInput(protocol),
      ...(engineEntry(protocol).icon ? { icon: engineEntry(protocol).icon } : {}),
      ...(status
        ? {
            installed: status.binary.found,
            ready: status.binary.found && status.account?.kind !== "none",
          }
        : {}),
    }
  }

  const loadEngines = async (fresh: boolean): Promise<readonly RawEngineRow[]> => {
    resetAvailableVendorsCache()
    const res = await api.verb<{ engines: readonly RawEngineRow[] }>("engine-list", [])
    const rows = await Promise.all(res.engines.map(probed))
    const at = Date.now()
    engineCache = { at, freshAt: fresh ? at : (engineCache?.freshAt ?? 0), engines: rows }
    return rows
  }

  const engines = async (opts?: EngineQueryOptions): Promise<readonly EngineRow[]> => {
    const forceFresh = opts?.fresh === true
    const wantFresh = forceFresh || opts?.maxAgeMs !== undefined
    const maxAge = opts?.maxAgeMs ?? (forceFresh ? 0 : ENGINE_CACHE_MS)
    const now = Date.now()
    const stamp = engineCache ? (wantFresh ? engineCache.freshAt : engineCache.at) : 0
    let rows: readonly RawEngineRow[]
    const triggerLoad = (fresh: boolean): Promise<readonly RawEngineRow[]> => {
      if (engineLoad && (!fresh || engineLoad.fresh)) return engineLoad.promise
      const entry = { fresh, promise: Promise.resolve<readonly RawEngineRow[]>([]) }
      entry.promise = loadEngines(fresh).finally(() => {
        if (engineLoad === entry) engineLoad = null
      })
      engineLoad = entry
      return entry.promise
    }
    if (engineCache && maxAge > 0 && now - stamp < maxAge) {
      rows = engineCache.engines
    } else if (engineCache && !forceFresh) {
      rows = engineCache.engines
      void triggerLoad(wantFresh).catch(() => {})
    } else {
      rows = await triggerLoad(wantFresh)
    }
    const mapped = withState(rows)
    return opts?.all === true ? mapped : mapped.filter((row) => row.enabled)
  }

  const offerable = async (id: string): Promise<EngineRow | undefined> => {
    resetAvailableVendorsCache()
    const known = knownEngineRows().find((row) => row.id === id)
    return known && withState([await probed(known)]).find((row) => row.enabled)
  }

  return {
    engines,
    offerable,
    cachedRows: (): readonly EngineIdentityRow[] => engineCache?.engines ?? knownEngineRows(),
  }
}
