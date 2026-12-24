import { keepOwnTab, ownTab } from "../lib/kept/own-tab.ts"
import { CELL_PX, MIN_WORKSPACE_WIDTH } from "../shell/layout.ts"
import { createStore } from "../store.ts"
import { menu, slideLayout } from "../ui.ts"

const SIDEBAR_WIDTH = 24

export const RAIL_MIN_PX = SIDEBAR_WIDTH * CELL_PX
export const RAIL_DEFAULT_PX = 280
const WIDTH_KEY = "rove.web.railWidth"
const FOLD_KEY = "rove.web.railFolded"

function storage(): Storage | null {
  return typeof localStorage !== "undefined" ? localStorage : null
}

function loadWidth(): number | null {
  const raw = Number(storage()?.getItem(WIDTH_KEY))
  return Number.isFinite(raw) && raw > 0 ? raw : null
}

export const railWidth = createStore<number | null>(loadWidth())
railWidth.subscribe(() => {
  const s = storage()
  if (!s) return
  const width = railWidth.get()
  if (width === null) s.removeItem(WIDTH_KEY)
  else s.setItem(WIDTH_KEY, String(Math.round(width)))
})
railWidth.subscribe(slideLayout)

export const railFolded = createStore<boolean>(ownTab(FOLD_KEY) === "1")
railFolded.subscribe(() => keepOwnTab(FOLD_KEY, railFolded.get() ? "1" : "0"))

export const railPeek = createStore<boolean>(false)
let peekTimer: number | null = null
let peekHovered = false
export function peekRail(open: boolean): void {
  if (peekTimer !== null) window.clearTimeout(peekTimer)
  peekTimer = null
  peekHovered = open
  if (open) railPeek.set(true)
  else peekTimer = window.setTimeout(() => menu.get() === null && railPeek.set(false), 250)
}
menu.subscribe(() => {
  if (menu.get() === null && railPeek.get() && !peekHovered) peekRail(false)
})
railFolded.subscribe(() => railPeek.set(false))

railFolded.subscribe(slideLayout)

export function clampRailWidth(px: number, viewport = window.innerWidth): number {
  const max = Math.max(RAIL_MIN_PX, viewport - MIN_WORKSPACE_WIDTH * CELL_PX)
  return Math.max(RAIL_MIN_PX, Math.min(max, Math.round(px)))
}
