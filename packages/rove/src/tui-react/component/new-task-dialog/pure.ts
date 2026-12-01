import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import { ALL_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export function resolveVendorSet(available: readonly VendorId[] | undefined): readonly VendorId[] {
  return available && available.length > 0 ? available : ALL_VENDORS
}

export function resolveInitialVendor(set: readonly VendorId[], preferred: VendorId | undefined): VendorId {
  const pref = preferred ?? DEFAULT_TASK_VENDOR
  return set.includes(pref) ? pref : (set[0] ?? DEFAULT_TASK_VENDOR)
}

export function toggleInSet(prev: ReadonlySet<string>, path: string): ReadonlySet<string> {
  const next = new Set(prev)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  return next
}

export function toggleSelectAll(prev: ReadonlySet<string>, paths: readonly string[]): ReadonlySet<string> {
  if (paths.length === 0) return prev
  const allSelected = paths.every((p) => prev.has(p))
  return allSelected ? new Set<string>() : new Set(paths)
}

export function toggleExtraRepo(picked: readonly string[], path: string, cap: number): readonly string[] {
  if (picked.includes(path)) return picked.filter((p) => p !== path)
  return picked.length >= cap ? picked : [...picked, path]
}
