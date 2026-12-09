import type { EngineQuotaAccount, EngineQuotaOverlay, EngineQuotaUsage } from "./contracts.ts"

const CORE_KINDS = new Set(["session", "weekly_all"])

// An old reading only headlines when nothing fresher can.
const rank = (account: EngineQuotaAccount): readonly [number, number] => {
  const [tier, n] = rankFresh(account)
  return [tier + (account.stale ? 3 : 0), n]
}

function rankFresh(account: EngineQuotaAccount): readonly [number, number] {
  const core = account.windows.filter((w) => CORE_KINDS.has(w.kind))
  const windows = core.length > 0 ? core : account.windows
  const spent = windows.filter((w) => w.percent >= 100)
  if (spent.length > 0) return [2, Math.max(...spent.map((w) => w.resetsAt ?? Number.POSITIVE_INFINITY))]
  const peak = Math.max(0, ...windows.map((w) => w.percent))
  return [account.active ? 0 : 1, peak]
}

export function headlineAccount(accounts: readonly EngineQuotaAccount[]): EngineQuotaAccount | null {
  let best: EngineQuotaAccount | null = null
  let bestRank: readonly [number, number] = [6, 0]
  for (const account of accounts) {
    if (account.windows.length === 0) continue
    const r = rank(account)
    if (r[0] < bestRank[0] || (r[0] === bestRank[0] && r[1] < bestRank[1])) {
      best = account
      bestRank = r
    }
  }
  return best
}

const key = (account: EngineQuotaAccount): string => account.label.trim().toLowerCase()

function without(accounts: readonly EngineQuotaAccount[], taken: readonly EngineQuotaAccount[]) {
  const seen = new Set(taken.map(key).filter(Boolean))
  return accounts.filter((a) => !seen.has(key(a))).map((a) => (a.active ? { ...a, active: false } : a))
}

function enrichFrom(
  accounts: readonly EngineQuotaAccount[],
  fallback: readonly EngineQuotaAccount[],
): EngineQuotaAccount[] {
  const byEmail = new Map<string, EngineQuotaAccount[]>()
  for (const a of fallback) {
    const email = key(a)
    if (!email) continue
    const list = byEmail.get(email) ?? []
    list.push(a)
    byEmail.set(email, list)
  }
  return accounts.map((a) => {
    const matches = byEmail.get(key(a))
    if (!matches?.length) return a
    const plan = a.plan ?? matches.find((m) => m.plan)?.plan
    const also = [
      ...new Set(
        [...(a.also ?? []), ...matches.flatMap((m) => [m.source, ...(m.also ?? [])])].filter((s) => s !== a.source),
      ),
    ]
    return {
      ...a,
      ...(plan ? { plan } : {}),
      ...(also.length > 0 ? { also } : {}),
    }
  })
}

export function mergeQuota(
  remote: EngineQuotaUsage | null,
  overlay: EngineQuotaOverlay | undefined,
): EngineQuotaUsage | null {
  if (!overlay || overlay.accounts.length === 0) return remote
  const mine = remote?.accounts ?? []
  const head = overlay.routed || !remote || remote.windows.length === 0 ? headlineAccount(overlay.accounts) : null
  if (!head) {
    if (!remote) {
      // Only unreadable accounts: list them so the failure shows, with no windows anything could read as quota.
      const capturedAt = Math.max(...overlay.accounts.map((a) => a.capturedAt))
      return { windows: [], capturedAt, accounts: [...overlay.accounts], via: "magpie" }
    }
    return { ...remote, accounts: [...enrichFrom(mine, overlay.accounts), ...without(overlay.accounts, mine)] }
  }
  return {
    windows: head.windows,
    capturedAt: head.capturedAt,
    accounts: [...enrichFrom(overlay.accounts, mine), ...without(mine, overlay.accounts)],
    via: "magpie",
  }
}
