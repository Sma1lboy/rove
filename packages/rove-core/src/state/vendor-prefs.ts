import { isContribEngine } from "../engine/core/engine-spec.ts"
import { DEFAULT_TASK_VENDOR } from "../types/task.ts"
import { BUILTIN_VENDORS, type VendorId, isBuiltinVendor } from "../types/vendor.ts"
import { getCustomEngineIds, getDisabledEngineIds, getPersistedString, setPersistedString } from "./repos.ts"

const LAST_ACTIVE_KEY = "lastActiveVendor"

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
