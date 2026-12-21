import { useEffect, useSyncExternalStore } from "react"
import type { AppModel } from "../model.ts"
import { type Mode, resolveMode, themeFor } from "../settings/prefs-theme.ts"
import { usePrefs } from "../settings/prefs.ts"
import { createStore, useStore } from "../store.ts"

const MAX_IDS = 500

/** Only the open session shows its color; the bridge refuses more than MAX_IDS ids, so archived ones stay out. */
export function colorIdsMissing(
  live: readonly { readonly id: string }[],
  open: string | null,
  have: Readonly<Record<string, string>>,
): string[] {
  const ids = new Set([...(open ? [open] : []), ...live.map((task) => task.id)])
  return [...ids].filter((id) => !(id in have)).slice(0, MAX_IDS)
}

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
      const ids = colorIdsMissing(model.tasks.get()?.tasks ?? [], model.selection.get().taskId, colors.get())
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
    const offs = [model.tasks.subscribe(fetchMissing), model.selection.subscribe(fetchMissing)]
    return () => {
      for (const off of offs) off()
    }
  }, [model, mode, state.loaded, state.prefs.taskColors, theme])
}

export function useTaskColor(taskId: string | null | undefined): string | undefined {
  const state = usePrefs()
  const all = useStore(colors)
  return taskId && state.prefs.taskColors === "on" ? all[taskId] : undefined
}
