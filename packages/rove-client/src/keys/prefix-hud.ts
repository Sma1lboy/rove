import { type ReadableState, createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"

export { PREFIX_GUIDE_DELAY_MS, PREFIX_HUD_TTL_MS } from "./prefix-hud-timing"

const MAX_ENTRIES = 3

export type PrefixHudEntry = {
  id: number
  prefixKey: string
  stroke: string
  action: string | null
  at: number
}

export type PrefixHudSnapshot = {
  guide: PrefixHudGuide | null
  entries: readonly PrefixHudEntry[]
}

export type PrefixHudOption = {
  stroke: string
  action: string
}

type PrefixHudGuide =
  | {
      readonly kind: "prefix"
      readonly armedAt: number
      readonly options: readonly PrefixHudOption[]
    }
  | {
      readonly kind: "direct"
      readonly options: readonly PrefixHudOption[]
    }

export type PrefixHudClock = {
  now(): number
  schedule(fn: () => void, ms: number): () => void
}

const realClock: PrefixHudClock = {
  now: () => Date.now(),
  schedule: (fn, ms) => {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
}

let clock: PrefixHudClock = realClock

export function prefixHudClock(): PrefixHudClock {
  return clock
}

export function setPrefixHudClock(next: PrefixHudClock | null): void {
  clock = next ?? realClock
}

const cell = createStateCell<PrefixHudSnapshot>({ guide: null, entries: [] })
let nextEntryId = 1

export const prefixHudState: ReadableState<PrefixHudSnapshot> = cell

export function prefixHudSetArmed(
  armed: boolean,
  options: readonly PrefixHudOption[] = [],
  armedAt: number | null = null,
): void {
  cell.update((current) => {
    if (!armed) return current.guide?.kind === "prefix" ? { ...current, guide: null } : current
    return { ...current, guide: { kind: "prefix", armedAt: armedAt ?? clock.now(), options } }
  })
}

export function prefixHudShowDirect(options: readonly PrefixHudOption[]): void {
  cell.update((current) => ({ ...current, guide: { kind: "direct", options } }))
}

export function prefixHudHideDirect(): void {
  cell.update((current) => (current.guide?.kind === "direct" ? { ...current, guide: null } : current))
}

export function prefixHudPush(entry: Omit<PrefixHudEntry, "id">): void {
  cell.update((current) => ({
    ...current,
    guide: null,
    entries: [...current.entries, { ...entry, id: nextEntryId++ }].slice(-MAX_ENTRIES),
  }))
}

export function resetPrefixHud(): void {
  cell.set({ guide: null, entries: [] })
}
