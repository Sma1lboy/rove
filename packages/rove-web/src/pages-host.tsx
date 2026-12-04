import { modRailRows } from "@sma1lboy/rove-core/lib/mods-core.ts"
import { CompareView } from "./compare-view.tsx"
import { t } from "./i18n/index.ts"
import { IssuesView } from "./issues-view.tsx"
import { KanbanView } from "./kanban-view.tsx"
import { openPage } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { ModsView } from "./mods-view.tsx"
import { startNewTask } from "./new-session-view.tsx"
import { useCopy } from "./pages-kit.ts"
import { RoutinesView } from "./routines-view.tsx"
import { SessionsView } from "./sessions-view.tsx"
import { openConnectors } from "./settings-view.tsx"
import { useStore } from "./store.ts"
import { type PageId, modFocus, page } from "./ui.ts"
import { RAIL_NAV } from "./ui/page.ts"
import { RailNavRow } from "./ui/rail-nav.tsx"
import { UpdateView } from "./update-view.tsx"
import { UsageView } from "./usage-page.tsx"

interface NavItem {
  readonly id: PageId & ("kanban" | "routines" | "issues" | "mods")
  readonly label: "kanban" | "automations" | "issues" | "mods"
  readonly mod?: "kanban" | "issues"
}

const MODS_NAV: NavItem = { id: "mods", label: "mods" }

const NAV: readonly NavItem[] = [
  { id: "kanban", label: "kanban", mod: "kanban" },
  { id: "routines", label: "automations" },
  { id: "issues", label: "issues", mod: "issues" },
]

export function usePageNav(model: AppModel): { id: string; label: string; active: boolean; onOpen: () => void }[] {
  const { nav } = useCopy()
  const open = useStore(page)
  const focus = useStore(modFocus)
  const installed = useStore(model.installedMods)
  const mods = modRailRows(useStore(model.mods))
  const focused = mods.some((mod) => mod.plugin === focus)
  const openMods = (plugin: string | null) => () => {
    modFocus.set(plugin)
    openPage("mods")
  }
  return [
    ...NAV.filter((item) => !item.mod || installed.has(item.mod)).flatMap((item) => [
      { id: item.id, label: nav[item.label], active: open === item.id, onOpen: () => openPage(item.id) },
      ...(item.id === "routines"
        ? [
            {
              id: "connectors",
              label: t("settings.sections.connectors"),
              active: false,
              onOpen: () => openConnectors(model),
            },
          ]
        : []),
    ]),
    ...mods.map((mod) => ({
      id: `mod:${mod.plugin}`,
      label: mod.name,
      active: open === "mods" && focus === mod.plugin,
      onOpen: openMods(mod.plugin),
    })),
    { id: MODS_NAV.id, label: nav[MODS_NAV.label], active: open === "mods" && !focused, onOpen: openMods(null) },
  ]
}

export function PageNav({ model }: { model: AppModel }) {
  const items = usePageNav(model)
  return (
    <div className={RAIL_NAV}>
      <RailNavRow plus onSelect={() => startNewTask()}>
        {t("rail.newTask")}
      </RailNavRow>
      {items.map((item) => (
        <RailNavRow key={item.id} active={item.active} onSelect={item.onOpen}>
          {item.label}
        </RailNavRow>
      ))}
    </div>
  )
}

export function PagesHost({ model, page: current }: { model: AppModel; page: PageId }) {
  const installed = useStore(model.installedMods)
  return current === "kanban" && installed.has("kanban") ? (
    <KanbanView model={model} />
  ) : current === "routines" ? (
    <RoutinesView model={model} />
  ) : current === "issues" && installed.has("issues") ? (
    <IssuesView model={model} />
  ) : current === "mods" ? (
    <ModsView model={model} />
  ) : current === "compare" ? (
    <CompareView model={model} />
  ) : current === "usage" ? (
    <UsageView model={model} />
  ) : current === "sessions" ? (
    <SessionsView model={model} />
  ) : current === "update" ? (
    <UpdateView client={model.client} />
  ) : null
}
