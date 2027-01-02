import { hasFarBots } from "../bots/members/far-bots.ts"
import { t } from "../i18n/index.ts"
import { prefsStore, savePref } from "../settings/prefs.ts"
import { createStore } from "../store.ts"
import { type MenuItem, menu } from "../ui.ts"
import {
  RAIL_GROUPS,
  RAIL_GROUP_LABEL,
  type RailGroup,
  WORKSPACE_GROUPS,
  railGroup,
  setRailGroup,
} from "./rail-group.ts"
import { railViews, setWorkspaceView } from "./rail-views.ts"
import { BOTS_KEY, SORT_MODES, type SortMode } from "./rail.ts"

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
    own ? t(value === "state" ? "rail.view.group.state" : "rail.view.group.none") : t(RAIL_GROUP_LABEL[value])
  return [
    {
      label: t("rail.view.groupBy"),
      children: (own ? WORKSPACE_GROUPS : RAIL_GROUPS).map((value) => ({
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
    ...(hasFarBots.get() && (workspace === undefined || workspace === `project:${BOTS_KEY}`)
      ? [
          {
            label: t("rail.view.farBots"),
            checked: prefsStore.get().prefs.railFarBots,
            run: () => savePref("railFarBots", !prefsStore.get().prefs.railFarBots),
          },
        ]
      : []),
  ]
}

export function openViewMenu(e: { currentTarget: Element }, workspace?: string): void {
  const box = e.currentTarget.getBoundingClientRect()
  menu.set({ x: box.left, y: box.bottom + 4, items: viewMenu(workspace), target: e.currentTarget })
}
