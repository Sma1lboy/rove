interface MergedPr {
  readonly lifecycle?: string
  readonly headSha?: string
  readonly baseRef?: string
}

interface Checkout {
  readonly added: number
  readonly deleted: number
  readonly head?: string
}

export function nothingSinceMerge(
  pr: MergedPr | null | undefined,
  changes: Checkout | null | undefined,
  repo: string,
  rows: readonly { readonly kind?: string; readonly repo: string; readonly branch: string }[],
): boolean {
  if (pr?.lifecycle !== "merged" || !pr.headSha || !changes || changes.added + changes.deleted > 0) return false
  return (
    changes.head === pr.headSha &&
    !rows.some((row) => row.kind === "task" && row.repo === repo && row.branch === pr.baseRef)
  )
}
