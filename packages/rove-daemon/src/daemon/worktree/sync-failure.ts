import type { SyncRepoResult } from "../contracts/land-contracts.ts"

export interface SyncFailure {
  readonly repo: string
  readonly code?: string
  readonly message: string
}

const rank = (repo: SyncRepoResult) => (repo.code === "SYNC_CONFLICT" ? 0 : repo.code ? 1 : 2)

export function syncFailure(repos: readonly SyncRepoResult[] | undefined): SyncFailure | undefined {
  const failed = (repos ?? []).filter((repo) => !repo.ok).sort((a, b) => rank(a) - rank(b))
  const first = failed[0]
  if (!first) return undefined
  const { name: repo, code } = first
  const lead = code ? `${code}: ` : ""
  const each = failed.map(({ name, error = "sync failed" }) => {
    const own = lead && error.startsWith(lead) ? error.slice(lead.length) : error
    return `${name}: ${own}`
  })
  return { repo, ...(code ? { code } : {}), message: lead + each.join("; ") }
}
