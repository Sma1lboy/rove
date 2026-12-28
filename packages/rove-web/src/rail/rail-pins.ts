import type { TaskRow } from "rove-bridge/protocol"
import { prefList } from "../lib/kept/pref-list.ts"
import { pinRank } from "./rail-states.ts"

const pinned = prefList("railPins")
export const railPins = pinned.store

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
  pinned.save(next)
}
