import { prefsStore, usePrefs } from "./prefs.ts"
import { relayed } from "./relay-transport.ts"

export type TermEngine = "xterm" | "ghostty"

const SCROLLBACK_MIN = 100
const SCROLLBACK_MAX = 100_000

const windowSearch = () => (typeof window !== "undefined" ? (window.location?.search ?? "") : "")

export function urlTermEngine(search = windowSearch()): TermEngine | null {
  const raw = new URLSearchParams(search).get("term")
  if (raw === "ghostty" || raw === "ghostty-worker") return "ghostty"
  if (raw === "xterm") return "xterm"
  return null
}

export function resolveTermEngine(pref: TermEngine, search?: string, overRelay = relayed): TermEngine {
  // ponytail: over the relay the client runs from blob: URLs, which the ghostty worker and its wasm cannot be resolved against; load them through the relay transport to lift this
  if (overRelay) return "xterm"
  return urlTermEngine(search) ?? pref
}

export function activeTermEngine(): TermEngine {
  return resolveTermEngine(prefsStore.get().prefs.termEngine)
}

export function useTermEngine(): TermEngine {
  const pref = usePrefs().prefs.termEngine
  return resolveTermEngine(pref)
}

export function termScrollbackRows(pref = prefsStore.get().prefs.scrollbackRows, search = windowSearch()): number {
  const raw = new URLSearchParams(search).get("scrollback")
  if (raw) {
    const parsed = Number.parseInt(raw, 10)
    if (Number.isFinite(parsed)) return Math.min(SCROLLBACK_MAX, Math.max(SCROLLBACK_MIN, parsed))
  }
  return pref
}
