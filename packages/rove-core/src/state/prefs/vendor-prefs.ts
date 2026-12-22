import { isContribEngine } from "../../engine/core/engine-spec.ts"
import { DEFAULT_TASK_VENDOR } from "../../types/task.ts"
import { BUILTIN_VENDORS, type VendorId, isBuiltinVendor } from "../../types/vendor.ts"
import { getCustomEngineIds, getDisabledEngineIds, getPersistedString, setPersistedString } from "../repos/repos.ts"
import { loadStateFile, updateStateFile } from "../store.ts"

const LAST_ACTIVE_KEY = "lastActiveVendor"
const LAST_PICKS_KEY = "lastEnginePicks"

export interface EnginePick {
  readonly model?: string
  readonly modelEffort?: string
}

function validVendor(value: string | undefined, customIds: readonly string[]): VendorId | undefined {
  const v = value?.trim()
  if (!v) return undefined
  if (getDisabledEngineIds().includes(v)) return undefined
  if (isBuiltinVendor(v) || isContribEngine(v) || customIds.includes(v)) return v
  return undefined
}

function firstEnabledVendor(): VendorId {
  const disabled = new Set(getDisabledEngineIds())
  return [...BUILTIN_VENDORS, ...getCustomEngineIds()].find((id) => !disabled.has(id)) ?? DEFAULT_TASK_VENDOR
}

export function getLastActiveVendor(): VendorId | undefined {
  return validVendor(getPersistedString(LAST_ACTIVE_KEY), getCustomEngineIds())
}

export function setLastActiveVendor(vendor: VendorId): void {
  setPersistedString(LAST_ACTIVE_KEY, vendor)
}

export function getGlobalDefaultVendor(): VendorId | undefined {
  const customIds = getCustomEngineIds()
  return (
    validVendor(getPersistedString("defaultVendor"), customIds) ??
    validVendor(getPersistedString("lastSelectedVendor"), customIds)
  )
}

export function setGlobalDefaultVendor(vendor: VendorId): void {
  setPersistedString("defaultVendor", vendor)
  setLastActiveVendor(vendor)
}

export function resolvePreferredVendor(): VendorId {
  return getLastActiveVendor() ?? getGlobalDefaultVendor() ?? firstEnabledVendor()
}

function pickField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

function readPicks(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
}

export function getLastEnginePick(vendor: VendorId): EnginePick {
  const entry = readPicks(loadStateFile()[LAST_PICKS_KEY])[vendor]
  if (!entry || typeof entry !== "object") return {}
  const { model, modelEffort } = entry as Record<string, unknown>
  const m = pickField(model)
  const e = pickField(modelEffort)
  return { ...(m ? { model: m } : {}), ...(e ? { modelEffort: e } : {}) }
}

export function setLastEnginePick(vendor: VendorId, pick: EnginePick): void {
  const model = pickField(pick.model)
  const modelEffort = pickField(pick.modelEffort)
  updateStateFile((state) => {
    const picks = readPicks(state[LAST_PICKS_KEY])
    if (model || modelEffort) picks[vendor] = { ...(model ? { model } : {}), ...(modelEffort ? { modelEffort } : {}) }
    else delete picks[vendor]
    state[LAST_PICKS_KEY] = picks
    return undefined
  })
}
