import { PREFIX_GUIDE_DELAY_MS, PREFIX_HUD_TTL_MS } from "@sma1lboy/rove-client/keys/prefix-hud-timing.ts"
import { createStore } from "./store.ts"

export const GUIDE_DELAY_MS = PREFIX_GUIDE_DELAY_MS
export const HUD_TTL_MS = PREFIX_HUD_TTL_MS
const MAX_ENTRIES = 3

export interface HudEntry {
  readonly id: number
  readonly stroke: string
  readonly action: string | null
  readonly at: number
}

export interface HudState {
  readonly guide: { readonly kind: "prefix"; readonly armedAt: number } | { readonly kind: "direct" } | null
  readonly entries: readonly HudEntry[]
}

export const hud = createStore<HudState>({ guide: null, entries: [] })

let nextEntry = 1

export function hudPush(stroke: string, action: string | null): void {
  const entry = { id: nextEntry++, stroke, action, at: Date.now() }
  hud.set({ guide: null, entries: [...hud.get().entries, entry].slice(-MAX_ENTRIES) })
}
