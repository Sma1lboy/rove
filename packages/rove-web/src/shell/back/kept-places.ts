import { type NewSessionStart, pageId, settingsSection, temporarySession } from "../../ui.ts"
import type { NavPlace, NavState } from "../nav-history.ts"

const KEY = "rove.web.places"

const lasts = (place: NavPlace) => place.kind !== "new" || !temporarySession(place.start)

function withoutText(place: NavPlace): NavPlace {
  if (place.kind !== "new") return place
  const { prompt: _prompt, ...start } = place.start
  return { kind: "new", start }
}

function read(raw: unknown): NavPlace | null {
  const place = (raw ?? {}) as Record<string, unknown>
  if (place.kind === "task" && typeof place.taskId === "string")
    return { kind: "task", taskId: place.taskId, tabId: typeof place.tabId === "string" ? place.tabId : null }
  const id = pageId(place.id)
  if (place.kind === "page" && id)
    return {
      kind: "page",
      id,
      ...(typeof place.space === "string" ? { space: place.space } : {}),
      ...(typeof place.session === "string" ? { session: place.session } : {}),
    }
  const section = settingsSection(place.section)
  if (place.kind === "settings" && section) return { kind: "settings", section }
  if (place.kind === "new" && place.start && typeof place.start === "object")
    return { kind: "new", start: place.start as NewSessionStart }
  return null
}

export function keptPlaces(): NavState | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { entries: unknown[]; at: number }
    const entries = raw.entries.map(read).filter((place) => place !== null)
    const known = Number.isInteger(raw.at) && raw.at >= 0 && raw.at < entries.length
    return known && entries.length === raw.entries.length ? { entries, at: raw.at } : null
  } catch {
    return null
  }
}

export function keepPlaces({ entries, at }: NavState): void {
  try {
    const kept = {
      entries: entries.filter(lasts).map(withoutText),
      at: entries.slice(0, at + 1).filter(lasts).length - 1,
    }
    sessionStorage.setItem(KEY, JSON.stringify(kept))
  } catch {}
}
