import { CELL_PX, MIN_WORKSPACE_WIDTH } from "./layout.ts"
import { PANEL_KINDS, type PanelKind } from "./panel-model.ts"
import { createStore } from "./store.ts"
import { slideLayout } from "./ui.ts"

export const LAUNCHED_KINDS = ["chat", ...PANEL_KINDS.filter((kind) => kind !== "chat")] as const
export type NarrowView = "terminal" | PanelKind
export const narrowView = createStore<NarrowView>("terminal")

const PHONE_VIEW_KEY = "rove.web.phoneView"
const PHONE_VIEW_KEPT = 200

function phoneViews(): Record<string, NarrowView> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PHONE_VIEW_KEY) ?? "{}")
    return saved && typeof saved === "object" ? (saved as Record<string, NarrowView>) : {}
  } catch {
    return {}
  }
}

export function openNarrowView(taskId: string | null, tabId: string | null): void {
  narrowView.set((taskId && tabId && phoneViews()[`${taskId}::${tabId}`]) || "terminal")
}

export function pickNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  narrowView.set(view)
  if (!tabId) return
  const key = `${taskId}::${tabId}`
  const { [key]: _old, ...rest } = phoneViews()
  const kept = Object.entries({ ...rest, [key]: view }).slice(-PHONE_VIEW_KEPT)
  localStorage.setItem(PHONE_VIEW_KEY, JSON.stringify(Object.fromEntries(kept)))
}

export const PANEL_MIN_PX = 280
const PANEL_WIDTH_KEY = "rove.web.panelWidth"
const PANEL_OPEN_KEY = "rove.web.panelOpen"

export const panelWidth = createStore<number | null>(
  (() => {
    const raw = Number(localStorage.getItem(PANEL_WIDTH_KEY))
    return Number.isFinite(raw) && raw > 0 ? raw : null
  })(),
)
panelWidth.subscribe(() => {
  const width = panelWidth.get()
  if (width === null) localStorage.removeItem(PANEL_WIDTH_KEY)
  else localStorage.setItem(PANEL_WIDTH_KEY, String(Math.round(width)))
})
panelWidth.subscribe(slideLayout)

export const panelOpen = createStore<boolean>(localStorage.getItem(PANEL_OPEN_KEY) === "1")
panelOpen.subscribe(() => localStorage.setItem(PANEL_OPEN_KEY, panelOpen.get() ? "1" : "0"))

export const panelExpanded = createStore<boolean>(false)
panelOpen.subscribe(() => {
  if (!panelOpen.get()) panelExpanded.set(false)
})

export function clampPanelWidth(px: number, railPx: number, viewport = window.innerWidth): number {
  const max = Math.max(PANEL_MIN_PX, viewport - railPx - MIN_WORKSPACE_WIDTH * CELL_PX)
  return Math.max(PANEL_MIN_PX, Math.min(max, Math.round(px)))
}
