import { snippetOf } from "./search-words.ts"

export interface NotSearched {
  readonly machine: string
  readonly reason: "no-answer" | "too-old"
}

interface Found<M> {
  readonly matches: readonly M[]
  readonly skipped: readonly { readonly taskId: string }[]
  readonly truncated: boolean
}

export function withOtherMachines<
  M extends { readonly at: string; readonly snippet: string },
  R extends Found<M>,
  O extends Found<M> & { readonly notSearched: readonly NotSearched[] },
>(query: string, here: R, there: O, limit: number): R & { readonly notSearched: readonly NotSearched[] } {
  const exact = (match: M) => Number(snippetOf(match.snippet, query)?.exact === true)
  const matches =
    there.matches.length === 0
      ? here.matches
      : [...here.matches, ...there.matches].sort(
          (a, b) => exact(b) - exact(a) || (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0),
        )
  return {
    ...here,
    matches: matches.slice(0, limit),
    skipped: [...here.skipped, ...there.skipped],
    truncated: here.truncated || there.truncated || matches.length > limit,
    notSearched: there.notSearched,
  }
}
