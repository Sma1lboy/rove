import type { RailGroup } from "./rail-group.ts"
import type { SortMode } from "./rail.ts"
import { createStore } from "./store.ts"

export interface WorkspaceView {
  readonly group?: RailGroup
  readonly sort?: SortMode
}
export type WorkspaceViews = Readonly<Record<string, WorkspaceView>>

const VIEWS_KEY = "rove.railViews"

function load(): WorkspaceViews {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "{}")
    return raw && typeof raw === "object" ? (raw as WorkspaceViews) : {}
  } catch {
    return {}
  }
}

export const railViews = createStore<WorkspaceViews>(load())

function save(next: WorkspaceViews): void {
  railViews.set(next)
  localStorage.setItem(VIEWS_KEY, JSON.stringify(next))
}

export function setWorkspaceView(id: string, patch: WorkspaceView): void {
  save({ ...railViews.get(), [id]: { ...railViews.get()[id], ...patch } })
}

export function clearWorkspaceViews(): void {
  save({})
}
