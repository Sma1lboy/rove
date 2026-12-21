import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { ReactNode } from "react"
import type { PageAction } from "../../tui/panes/sidebar/nav-core"
import { useAccessor } from "../lib/use-accessor"

export interface PageProps {
  readonly orchestrator: RemoteOrchestrator
  readonly focused: boolean
  readonly onClose: () => void
  readonly onOpenTask: (taskId: string, tabId?: string) => void
  readonly selectedTask: Task | undefined
  readonly engineStates: ReadonlyMap<string, TaskEngineState>
}

export type PageComponent = (props: PageProps) => ReactNode

export interface PageEntry {
  readonly id: string
  readonly title: () => string
  readonly order: number
  readonly action?: PageAction
  readonly component: PageComponent
  readonly modId?: string
}

const sources = createStateCell<ReadonlyMap<string, readonly PageEntry[]>>(new Map(), "pages")

export function setPageSource(source: string, entries: readonly PageEntry[]): void {
  sources.update((current) => {
    const next = new Map(current)
    if (entries.length === 0) next.delete(source)
    else next.set(source, entries)
    return next
  })
}

export function replacePageSources(prefix: string, next: ReadonlyMap<string, readonly PageEntry[]>): void {
  sources.update((current) => {
    const merged = new Map([...current].filter(([key]) => !key.startsWith(prefix)))
    for (const [key, entries] of next) if (entries.length > 0) merged.set(`${prefix}${key}`, entries)
    return merged
  })
}

function sortedEntries(map: ReadonlyMap<string, readonly PageEntry[]>): PageEntry[] {
  return [...map.values()].flat().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

let lastMap: ReadonlyMap<string, readonly PageEntry[]> | null = null
let lastSorted: readonly PageEntry[] = []

export function pageEntries(): readonly PageEntry[] {
  const map = sources.get()
  if (map === lastMap) return lastSorted
  const claimed = new Set<string>()
  lastSorted = sortedEntries(map).map((entry) => {
    if (!entry.action) return entry
    if (claimed.has(entry.action)) {
      const { action: _taken, ...rest } = entry
      return rest
    }
    claimed.add(entry.action)
    return entry
  })
  lastMap = map
  return lastSorted
}

export function usePageEntries(): readonly PageEntry[] {
  useAccessor(sources)
  return pageEntries()
}
