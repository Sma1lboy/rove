const PR_URL = /([^/\s]+\/[^/\s]+)\/pull\/(\d+)/
const PR_NUMBER = /^#?(\d+)$/

interface KnownPr {
  readonly number?: number
  readonly url?: string
}

export function prMatches(query: string, prs: readonly (KnownPr | null | undefined)[]): boolean {
  const q = query.trim()
  const link = PR_URL.exec(q)
  if (link) {
    const path = link[0].toLowerCase()
    return prs.some((pr) => PR_URL.exec(pr?.url ?? "")?.[0].toLowerCase() === path)
  }
  const digits = PR_NUMBER.exec(q)?.[1]
  return digits !== undefined && prs.some((pr) => pr?.number !== undefined && String(pr.number).startsWith(digits))
}
