import type { TaskRow } from "rove-bridge/protocol"
import { prefsStore, savePref } from "../settings/prefs.ts"
import { createStore } from "../store.ts"
import { pinRank } from "./rail-states.ts"

const PINS_KEY = "rove.railPins"

function load(): readonly string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]")
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export const railPins = createStore<readonly string[]>(load())

function show(next: readonly string[]): void {
  const json = JSON.stringify(next)
  if (json === JSON.stringify(railPins.get())) return
  railPins.set(next)
  localStorage.setItem(PINS_KEY, json)
}

prefsStore.subscribe(() => {
  const { loaded, prefs } = prefsStore.get()
  if (loaded && Array.isArray(prefs.railPins)) show(prefs.railPins)
})

export function placePin(
  tasks: readonly TaskRow[],
  every: readonly TaskRow[],
  fromId: string,
  toId: string,
  side: "above" | "below",
): void {
  const pins = railPins.get()
  const rank = pinRank(pins)
  const ids = tasks
    .filter((task) => task.pinned)
    .sort((a, b) => rank(a) - rank(b))
    .map((task) => task.id)
    .filter((id) => id !== fromId)
  const at = ids.indexOf(toId)
  if (at < 0) return
  ids.splice(side === "above" ? at : at + 1, 0, fromId)
  const live = new Set(every.filter((task) => task.pinned).map((task) => task.id))
  const next = [...ids, ...pins.filter((id) => !ids.includes(id) && live.has(id))]
  show(next)
  savePref("railPins", next)
}
