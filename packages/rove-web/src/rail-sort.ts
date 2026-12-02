import { t } from "./i18n/index.ts"
import { prefsStore, savePref } from "./prefs.ts"
import { RAIL_GROUPS, type RailGroup, railGroup, setRailGroup } from "./rail-group.ts"
import { railViews, setWorkspaceView } from "./rail-views.ts"
import { SORT_MODES, type SortMode } from "./rail.ts"
import { createStore } from "./store.ts"
import { type MenuItem, menu } from "./ui.ts"

const SORT_KEY = "rove.activeSortMode"

export function loadSort(): SortMode {
  const saved = localStorage.getItem(SORT_KEY)
  return SORT_MODES.find((mode) => mode === saved) ?? "recent"
}

export const railSort = createStore<SortMode>(loadSort())

function show(next: SortMode): void {
  if (next === railSort.get()) return
  railSort.set(next)
  localStorage.setItem(SORT_KEY, next)
}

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

function viewMenu(workspace: string | undefined): MenuItem[] {
  const own = workspace === undefined ? undefined : (railViews.get()[workspace] ?? {})
  const group = own ? (own.group ?? "project") : railGroup.get()
  const sort = own?.sort ?? railSort.get()
  const pickGroup = (next: RailGroup) =>
    workspace === undefined ? setRailGroup(next) : setWorkspaceView(workspace, { group: next })
  const pickSort = (next: SortMode) =>
    workspace === undefined ? setRailSort(next) : setWorkspaceView(workspace, { sort: next })
  const groupLabel = (value: RailGroup) =>
    own
      ? t(value === "state" ? "rail.view.group.state" : "rail.view.group.none")
      : t(value === "state" ? "settings.appearance.railGroupState" : "settings.appearance.railGroupProject")
  return [
    {
      label: t("rail.view.groupBy"),
      children: RAIL_GROUPS.map((value) => ({
        label: groupLabel(value),
        checked: group === value,
        run: () => pickGroup(value),
      })),
    },
    {
      label: t("rail.view.sortBy"),
      children: SORT_MODES.map((mode) => ({
        label: t(`rail.view.sort.${mode}`),
        checked: sort === mode,
        run: () => pickSort(mode),
      })),
    },
  ]
}

/** `workspace` is the header's row id; without one the menu edits the whole-rail default. */
export function openViewMenu(e: { currentTarget: Element }, workspace?: string): void {
  const box = e.currentTarget.getBoundingClientRect()
  menu.set({ x: box.left, y: box.bottom + 4, items: viewMenu(workspace), target: e.currentTarget })
}
