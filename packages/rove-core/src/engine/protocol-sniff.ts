import { BUILTIN_VENDORS, type VendorId, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import { GENERIC_PROTOCOL, getEngineProtocol, resolveCommandProtocol } from "./engine-presets.ts"
import { engineSpec } from "./engine-spec.ts"

export function sniffProtocolFromTitle(title: string | null | undefined): VendorId | null {
  const trimmed = title?.trim()
  if (!trimmed) return null
  const owners = new Map<string, VendorId[]>()
  for (const vendor of BUILTIN_VENDORS) {
    for (const glyph of engineSpec(vendor).terminalTitle?.statusPrefixes ?? []) {
      owners.set(glyph, [...(owners.get(glyph) ?? []), vendor])
    }
  }
  for (const glyph of [...owners.keys()].sort((a, b) => b.length - a.length)) {
    if (!trimmed.startsWith(glyph)) continue
    if (trimmed.slice(glyph.length).trim().length === 0) continue
    const vendors = owners.get(glyph) ?? []
    if (vendors.length === 1) return vendors[0]
    return null
  }
  return null
}

export async function sniffProtocolFromSessions(worktree: string | undefined): Promise<VendorId | null> {
  if (!worktree) return null
  const { engineEntry } = await import("./registry.ts")
  const found: VendorId[] = []
  for (const vendor of BUILTIN_VENDORS) {
    try {
      const ids = await engineEntry(vendor).history.listSessionIdsForWorktree(worktree)
      if (ids.length > 0) found.push(vendor)
    } catch {}
  }
  return found.length === 1 ? found[0] : null
}

export interface LiveSessionEvidence {
  readonly walkVendor: string | null
  readonly title: string
}

export function protocolUpgradeFromLiveSession(
  task: { readonly vendor?: string; readonly command?: string },
  evidence: LiveSessionEvidence,
): { command: string; vendor: VendorId } | null {
  const command = task.command?.trim()
  if (!command) return null
  if (task.vendor && isBuiltinVendor(task.vendor)) return null
  if (resolveCommandProtocol(command) !== GENERIC_PROTOCOL) return null
  const walk = evidence.walkVendor
  const vendor = walk !== null && isBuiltinVendor(walk) ? walk : sniffProtocolFromTitle(evidence.title)
  return vendor ? { command, vendor } : null
}

export function protocolWriteBackFromLiveSession(
  task: { readonly vendor?: string },
  evidence: LiveSessionEvidence,
  customEngineIds: readonly string[],
): { id: string; protocol: VendorId } | null {
  const id = task.vendor?.trim()
  if (!id) return null
  if (getEngineProtocol(id) !== undefined) return null
  if (!customEngineIds.includes(id)) return null
  const walk = evidence.walkVendor
  return walk !== null && isBuiltinVendor(walk) ? { id, protocol: walk } : null
}
