export type VendorId = "claude" | "codex" | "copilot" | "kimi" | (string & {})

export const BUILTIN_VENDORS = ["claude", "codex", "copilot", "kimi", "pi", "omp", "bob"] as const
export type BuiltinVendorId = (typeof BUILTIN_VENDORS)[number]

export const DEFAULT_VENDOR: BuiltinVendorId = BUILTIN_VENDORS[0]

export const ALL_VENDORS: readonly VendorId[] = [...BUILTIN_VENDORS]

export function isBuiltinVendor(id: string | undefined): id is BuiltinVendorId {
  return id !== undefined && (BUILTIN_VENDORS as readonly string[]).includes(id)
}

export function nextVendorWithin(list: readonly VendorId[], current: VendorId): VendorId {
  if (list.length === 0) return current
  const i = list.indexOf(current)
  return list[(i + 1) % list.length] ?? list[0] ?? current
}

export function prevVendorWithin(list: readonly VendorId[], current: VendorId): VendorId {
  if (list.length === 0) return current
  const i = list.indexOf(current)
  if (i < 0) return list[list.length - 1] ?? current
  return list[(i - 1 + list.length) % list.length] ?? current
}

export function coerceVendorId(value: string | undefined): VendorId {
  const v = value?.trim()
  return v && v.length > 0 ? v : "claude"
}

export function resolvePersistedVendor(value: string | undefined, customEngineIds: readonly string[] = []): VendorId {
  const v = value?.trim()
  if (!v) return "claude"
  if (isBuiltinVendor(v)) return v
  if (customEngineIds.includes(v)) return v
  return "claude"
}
