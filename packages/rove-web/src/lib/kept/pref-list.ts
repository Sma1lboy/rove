import { prefsStore, savePref } from "../../settings/prefs.ts"
import { type Store, createStore } from "../../store.ts"

type ListPref = "railPins" | "railHidden"

function load(key: string): readonly string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export function prefList(pref: ListPref): {
  readonly store: Store<readonly string[]>
  readonly save: (next: readonly string[]) => void
} {
  const key = `rove.${pref}`
  const store = createStore(load(key))
  const show = (next: readonly string[]): void => {
    const json = JSON.stringify(next)
    if (json === JSON.stringify(store.get())) return
    store.set(next)
    localStorage.setItem(key, json)
  }
  prefsStore.subscribe(() => {
    const { loaded, prefs } = prefsStore.get()
    const saved = prefs[pref]
    if (loaded && Array.isArray(saved)) show(saved)
  })
  return {
    store,
    save(next) {
      show(next)
      savePref(pref, next)
    },
  }
}
