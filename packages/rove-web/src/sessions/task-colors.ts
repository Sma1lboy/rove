import { useEffect, useSyncExternalStore } from "react"
import type { AppModel } from "../model.ts"
import { type Mode, resolveMode, themeFor } from "../settings/prefs-theme.ts"
import { usePrefs } from "../settings/prefs.ts"
import { createStore, useStore } from "../store.ts"

const colors = createStore<Readonly<Record<string, string>>>({})
let computedFor = ""

const DARK_QUERY = "(prefers-color-scheme: dark)"

function watchScheme(listener: () => void): () => void {
  const query = window.matchMedia(DARK_QUERY)
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}

export function useSystemDark(): boolean {
  return useSyncExternalStore(
    watchScheme,
    () => window.matchMedia(DARK_QUERY).matches,
    () => true,
  )
}

export function useMode(): Mode {
  const dark = useSystemDark()
  return resolveMode(usePrefs().prefs.themeMode, dark)
}

export function useTaskColorFeed(model: AppModel): void {
  const mode = useMode()
  const state = usePrefs()
  const theme = themeFor(state.prefs, mode)
  useEffect(() => {
    if (!state.loaded || state.prefs.taskColors !== "on") return
    const scope = `${theme}/${mode}`
    if (scope !== computedFor) {
      computedFor = scope
      colors.set({})
    }
    const fetchMissing = () => {
      const have = colors.get()
      const payload = model.tasks.get()
      const rows = [...(payload?.tasks ?? []), ...(payload?.archived ?? [])]
      const ids = rows.map((task) => task.id).filter((id) => !(id in have))
      if (ids.length === 0) return
      void model.client
        .request<{ colors: Record<string, string> }>("theme.taskColors", {
          theme,
          mode,
          taskIds: ids,
        })
        .then((reply) => {
          if (computedFor === scope) colors.set({ ...colors.get(), ...reply.colors })
        })
        .catch(() => undefined)
    }
    fetchMissing()
    return model.tasks.subscribe(fetchMissing)
  }, [model, mode, state.loaded, state.prefs.taskColors, theme])
}

export function useTaskColor(taskId: string | null | undefined): string | undefined {
  const state = usePrefs()
  const all = useStore(colors)
  return taskId && state.prefs.taskColors === "on" ? all[taskId] : undefined
}
