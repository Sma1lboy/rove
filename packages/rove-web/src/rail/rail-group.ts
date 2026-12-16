import { prefsStore, savePref } from "../settings/prefs.ts"
import { createStore } from "../store.ts"

export const RAIL_GROUPS = ["project", "state", "latest"] as const
export type RailGroup = (typeof RAIL_GROUPS)[number]
export const RAIL_GROUP_LABEL = {
  project: "settings.appearance.railGroupProject",
  state: "settings.appearance.railGroupState",
  latest: "settings.appearance.railGroupLatest",
} as const satisfies Record<RailGroup, string>
export const WORKSPACE_GROUPS = ["project", "state"] as const satisfies readonly RailGroup[]

const GROUP_KEY = "rove.railGroup"

export const railGroup = createStore<RailGroup>(
  RAIL_GROUPS.find((mode) => mode === localStorage.getItem(GROUP_KEY)) ?? "project",
)

function show(next: RailGroup): void {
  if (next === railGroup.get()) return
  railGroup.set(next)
  localStorage.setItem(GROUP_KEY, next)
}

prefsStore.subscribe(() => {
  const { loaded, prefs } = prefsStore.get()
  if (loaded && RAIL_GROUPS.includes(prefs.railGroup)) show(prefs.railGroup)
})

export function setRailGroup(next: RailGroup): void {
  show(next)
  savePref("railGroup", next)
}
