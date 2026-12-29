import { type NotSearched, withOtherMachines } from "@sma1lboy/rove-core/lib/pure/display/search-merge.ts"

export interface Hit {
  readonly taskId: string
  readonly title: string
  readonly tabId?: string
  readonly sessionId?: string
  readonly machine?: string
  readonly role: "user" | "assistant"
  readonly at: string
  readonly snippet: string
  readonly from?: string
}

export interface Reply {
  readonly matches: readonly Hit[]
  readonly skipped: readonly { readonly taskId: string }[]
  readonly truncated: boolean
  readonly notSearched?: readonly NotSearched[]
}

export type Elsewhere = Reply & Required<Pick<Reply, "notSearched">>

export const MIN_CHARS = 2
const MAX_HITS = 100

export interface SaidQuery {
  readonly query: string
  readonly repo?: string
  readonly limit?: number
}

export async function searchSaid<R>(
  ask: (args: SaidQuery) => Promise<R>,
  query: string,
  repo?: string | null,
): Promise<R> {
  if (!repo) return ask({ query })
  if (repo.includes("://")) return ask({ query, limit: MAX_HITS })
  try {
    return await ask({ query, repo })
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code !== "REPO_UNRESOLVABLE") throw err
    return ask({ query, limit: MAX_HITS })
  }
}

export type HitState =
  | { readonly kind: "idle" }
  | { readonly kind: "searching" }
  | { readonly kind: "done"; readonly query: string; readonly reply: Reply; readonly waiting?: true }
  | { readonly kind: "failed"; readonly query: string; readonly message: string }

export const DEBOUNCE_MS = 300

export interface HitSearch {
  readonly run: (text: string) => void
  readonly stop: () => void
}

export function hitSearch(
  request: (query: string) => Promise<Reply>,
  report: (state: HitState) => void,
  debounceMs = DEBOUNCE_MS,
  elsewhere?: (query: string) => Promise<Elsewhere>,
): HitSearch {
  let turn = 0
  let cancelTimer: (() => void) | undefined
  const stop = () => {
    turn++
    cancelTimer?.()
    cancelTimer = undefined
  }
  return {
    stop,
    run: (text) => {
      stop()
      const q = text.trim()
      if (q.length < MIN_CHARS) {
        report({ kind: "idle" })
        return
      }
      const mine = turn
      const timer = setTimeout(() => {
        report({ kind: "searching" })
        const there = elsewhere?.(q).catch(() => null)
        request(q).then(
          async (reply) => {
            if (mine !== turn) return
            report({ kind: "done", query: q, reply, ...(there ? { waiting: true } : {}) })
            if (!there) return
            const found = await there
            if (mine !== turn) return
            report({ kind: "done", query: q, reply: found ? withOtherMachines(q, reply, found, MAX_HITS) : reply })
          },
          (err: unknown) =>
            mine === turn &&
            report({ kind: "failed", query: q, message: err instanceof Error ? err.message : String(err) }),
        )
      }, debounceMs)
      cancelTimer = () => clearTimeout(timer)
    },
  }
}
