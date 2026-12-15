export interface Pinned {
  readonly place?: string
  readonly gone: boolean
}

export function pinned(chosen: string | null, list: readonly string[]): Pinned {
  if (chosen === null) return { gone: false }
  return list.includes(chosen) ? { place: chosen, gone: false } : { gone: true }
}

interface Named {
  readonly id: string
  readonly title: string
  readonly branch: string
  readonly place: string
}

export function sessionLabels(rows: readonly Named[]): Map<string, string> {
  const count = (of: (row: Named) => string) => {
    const seen = new Map<string, number>()
    for (const row of rows) seen.set(of(row), (seen.get(of(row)) ?? 0) + 1)
    return (row: Named) => (seen.get(of(row)) ?? 0) > 1
  }
  const branched = (row: Named) => [row.title, row.place, row.branch].filter(Boolean).join(" · ")
  const sameTitle = count((row) => row.title)
  const sameBranch = count(branched)
  return new Map(
    rows.map((row) => [
      row.id,
      !sameTitle(row) ? row.title : !sameBranch(row) ? branched(row) : `${branched(row)} · …${row.id.slice(-4)}`,
    ]),
  )
}
