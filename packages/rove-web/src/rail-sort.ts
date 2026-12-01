/**
 * The rail's sort mode, shared by the rail and by Reorder (which needs manual order). One answer for every
 * browser on the daemon (the `railSort` pref); localStorage only draws the first frame in it.
 */

import { t } from "./i18n/index.ts"
import { prefsStore, savePref } from "./prefs.ts"
import { RAIL_GROUPS, railGroup, setRailGroup } from "./rail-group.ts"
import { SORT_MODES, type SortMode } from "./rail.ts"
import { createStore } from "./store.ts"
import { type MenuItem, menu } from "./ui.ts"

const SORT_KEY = "rove.activeSortMode"

export function loadSort(): SortMode {
  const saved = localStorage.getItem(SORT_KEY)
  // Recency by default; "default" (manual order) is one `t` away and what drag and Reorder need.
  return SORT_MODES.find((mode) => mode === saved) ?? "recent"
}

export const railSort = createStore<SortMode>(loadSort())

function show(next: SortMode): void {
  if (next === railSort.get()) return
  railSort.set(next)
  localStorage.setItem(SORT_KEY, next)
}

// Another browser changed it, or this one just did.
prefsStore.subscribe(() => {
  const { loaded, prefs } = prefsStore.get()
  if (loaded && SORT_MODES.includes(prefs.railSort)) show(prefs.railSort)
})

export function setRailSort(next: SortMode): void {
  show(next)
  savePref("railSort", next)
}

export function cycleRailSort(): void {
  setRailSort(SORT_MODES[(SORT_MODES.indexOf(railSort.get()) + 1) % SORT_MODES.length] ?? "default")
}

function viewMenu(): MenuItem[] {
  return [
    {
      label: t("rail.view.groupBy"),
      children: RAIL_GROUPS.map((group) => ({
        label: t(group === "state" ? "settings.appearance.railGroupState" : "settings.appearance.railGroupProject"),
        checked: railGroup.get() === group,
        run: () => setRailGroup(group),
      })),
    },
    {
      label: t("rail.view.sortBy"),
      children: SORT_MODES.map((mode) => ({
        label: t(`rail.view.sort.${mode}`),
        checked: railSort.get() === mode,
        run: () => setRailSort(mode),
      })),
    },
  ]
}

/** The group header's view button: the menu opens under it. */
export function openViewMenu(e: { currentTarget: Element }): void {
  const box = e.currentTarget.getBoundingClientRect()
  menu.set({ x: box.left, y: box.bottom + 4, items: viewMenu(), target: e.currentTarget })
}
