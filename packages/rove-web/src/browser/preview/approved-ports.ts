const APPROVED_PORTS_KEY = "rove.proxyPorts.v1"
const DEFAULT_HOST_SCOPE = "default"
const MAX_PORTS_PER_HOST = 64

const approvedByHost = new Map<string, Set<number>>()
let approvedLoaded = false

function hostScope(hostKey?: string): string {
  const trimmed = hostKey?.trim()
  if (trimmed) return trimmed
  if (typeof location !== "undefined" && location.origin && location.origin !== "null") return location.origin
  return DEFAULT_HOST_SCOPE
}

const scopeOf = (hostKey: string | undefined, machine: string | undefined): string =>
  machine === undefined ? hostScope(hostKey) : `${hostScope(hostKey)}\n${machine}`

function hydrateApprovedPorts(): void {
  if (approvedLoaded) return
  approvedLoaded = true
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(APPROVED_PORTS_KEY) : null
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return
    for (const [scope, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const set = new Set<number>()
      for (const item of list) {
        if (typeof item === "number" && Number.isInteger(item) && item >= 1 && item <= 65535) {
          set.add(item)
          if (set.size >= MAX_PORTS_PER_HOST) break
        }
      }
      if (set.size > 0) approvedByHost.set(scope, set)
    }
  } catch {}
}

function persistApprovedPorts(): void {
  try {
    if (typeof localStorage === "undefined") return
    const out: Record<string, number[]> = {}
    for (const [scope, set] of approvedByHost) {
      if (set.size > 0) out[scope] = [...set]
    }
    if (Object.keys(out).length === 0) localStorage.removeItem(APPROVED_PORTS_KEY)
    else localStorage.setItem(APPROVED_PORTS_KEY, JSON.stringify(out))
  } catch {}
}

export function approveProxyPort(port: number, hostKey?: string, machine?: string): void {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return
  hydrateApprovedPorts()
  const scope = scopeOf(hostKey, machine)
  let set = approvedByHost.get(scope)
  if (!set) {
    set = new Set<number>()
    approvedByHost.set(scope, set)
  }
  if (set.has(port)) return
  set.add(port)
  while (set.size > MAX_PORTS_PER_HOST) {
    const oldest = set.values().next().value
    if (oldest === undefined) break
    set.delete(oldest)
  }
  persistApprovedPorts()
}

export function isProxyPortApproved(port: number, hostKey?: string, machine?: string): boolean {
  hydrateApprovedPorts()
  const scope = scopeOf(hostKey, machine)
  if (approvedByHost.get(scope)?.has(port)) return true
  if (machine !== undefined) return false
  if (hostKey && approvedByHost.get(hostScope(undefined))?.has(port)) return true
  return approvedByHost.get(DEFAULT_HOST_SCOPE)?.has(port) === true
}

export function revokeApprovedProxyPort(port: number, hostKey?: string): void {
  hydrateApprovedPorts()
  let changed = false
  const scopes = hostKey ? [hostScope(hostKey), hostScope(undefined), DEFAULT_HOST_SCOPE] : [hostScope(undefined)]
  for (const scope of scopes) {
    const set = approvedByHost.get(scope)
    if (set?.delete(port)) {
      changed = true
      if (set.size === 0) approvedByHost.delete(scope)
    }
  }
  if (changed) persistApprovedPorts()
}

export function listApprovedProxyPorts(hostKey?: string): number[] {
  hydrateApprovedPorts()
  return [...(approvedByHost.get(hostScope(hostKey)) ?? [])].sort((a, b) => a - b)
}

export function forgetApprovedPorts(): void {
  approvedByHost.clear()
  approvedLoaded = false
}

export function clearStoredPorts(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(APPROVED_PORTS_KEY)
  } catch {}
}
