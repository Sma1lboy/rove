import { prefsStore, savePref } from "../settings/prefs.ts"
import { createStore } from "../store.ts"
import type { RailGroup } from "./rail-group.ts"
import type { SortMode } from "./rail.ts"

export interface WorkspaceView {
  readonly group?: RailGroup
  readonly sort?: SortMode
}
export type WorkspaceViews = Readonly<Record<string, WorkspaceView>>

const VIEWS_KEY = "rove.railViews"

function load(): WorkspaceViews {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "{}")
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as WorkspaceViews) : {}
  } catch {
    return {}
  }
}

export const railViews = createStore<WorkspaceViews>(load())

function show(next: WorkspaceViews): void {
  const json = JSON.stringify(next)
  if (json === JSON.stringify(railViews.get())) return
  railViews.set(next)
  localStorage.setItem(VIEWS_KEY, json)
}

prefsStore.subscribe(() => {
  const { loaded, prefs } = prefsStore.get()
  if (loaded && prefs.railViews && typeof prefs.railViews === "object" && !Array.isArray(prefs.railViews)) {
    show(prefs.railViews)
  }
})

export function setWorkspaceView(id: string, patch: WorkspaceView): void {
  const next = { ...railViews.get(), [id]: { ...railViews.get()[id], ...patch } }
  show(next)
  savePref("railViews", next)
}

export function clearWorkspaceViews(): void {
  show({})
  savePref("railViews", {})
}
