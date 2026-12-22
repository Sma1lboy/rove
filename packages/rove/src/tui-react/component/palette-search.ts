import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { isNamedDir } from "@sma1lboy/rove-client/sidebar/tree-labels.ts"
import { transcriptOrigin } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { type SearchResult, searchTasks } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useMemo, useRef, useState } from "react"

export const MIN_CHARS = 2
export const DEBOUNCE_MS = 300
const LIMIT = 30

export interface PaletteSearch {
  readonly orchestrator: RemoteOrchestrator
  readonly tasks: readonly Task[]
  readonly openTask: (taskId: string, tabId?: string) => void
  readonly debounceMs?: number
}

export type SaidState =
  | { readonly kind: "idle" }
  | { readonly kind: "searching" }
  | { readonly kind: "done"; readonly result: SearchResult }
  | { readonly kind: "failed"; readonly reason: string }

export function matchingTasks(tasks: readonly Task[], query: string): readonly Task[] {
  const q = query.trim()
  if (!q) return []
  return tasks.filter(
    (task) =>
      (task.kind !== "dir" || isNamedDir(task)) &&
      (fuzzyMatch(q, task.title) ||
        task.branch?.toLowerCase().includes(q.toLowerCase()) ||
        prMatches(q, [task.prStatus, ...(task.sessionPrs ?? [])])),
  )
}

export function useSaid(search: PaletteSearch | undefined, query: string): SaidState {
  const [state, setState] = useState<SaidState>({ kind: "idle" })
  const seq = useRef(0)
  const orchestrator = search?.orchestrator
  const debounceMs = search?.debounceMs ?? DEBOUNCE_MS
  useEffect(() => {
    const q = query.trim()
    const mine = ++seq.current
    if (!orchestrator || q.length < MIN_CHARS) {
      setState({ kind: "idle" })
      return
    }
    const timer = setTimeout(() => {
      setState({ kind: "searching" })
      const tasks = orchestrator.listTasks().map((task) => transcriptOrigin(orchestrator.rpc, task))
      searchTasks(tasks, q, LIMIT).then(
        (result) => mine === seq.current && setState({ kind: "done", result }),
        (err: unknown) =>
          mine === seq.current &&
          setState({ kind: "failed", reason: err instanceof Error ? err.message : String(err) }),
      )
    }, debounceMs)
    return () => clearTimeout(timer)
  }, [query, orchestrator, debounceMs])
  return state
}

export function useMatchingTasks(search: PaletteSearch | undefined, query: string): readonly Task[] {
  const tasks = search?.tasks
  return useMemo(() => (tasks ? matchingTasks(tasks, query) : []), [tasks, query])
}

export function splitMarked(text: string, needle: string): readonly string[] {
  const n = needle.trim().toLowerCase()
  if (!n) return [text]
  const lower = text.toLowerCase()
  const parts: string[] = []
  let from = 0
  for (let at = lower.indexOf(n); at >= 0; at = lower.indexOf(n, from)) {
    parts.push(text.slice(from, at), text.slice(at, at + n.length))
    from = at + n.length
  }
  parts.push(text.slice(from))
  return parts
}
