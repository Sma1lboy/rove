import { CompareView } from "./compare-view.tsx"
import { t } from "./i18n/index.ts"
import { IssuesView } from "./issues-view.tsx"
import { KanbanView } from "./kanban-view.tsx"
import { openPage } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { ModsManager } from "./mods-manager.tsx"
import { ModsView } from "./mods-view.tsx"
import { startNewTask } from "./new-session-view.tsx"
import { useCopy } from "./pages-kit.ts"
import { RoutinesView } from "./routines-view.tsx"
import { SessionsView } from "./sessions-view.tsx"
import { useStore } from "./store.ts"
import { type PageId, page } from "./ui.ts"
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
  const focus = useStore(model.modFocus)
  const installed = useStore(model.installedMods)
  const modPlugins = useStore(model.modPlugins)
  const shown = NAV.filter((item) => !item.mod || installed.has(item.mod))
  const modRows = modPlugins
    .filter((p) => p.enabled)
    .map((p) => ({
      id: `mod:${p.id}`,
      label: p.id.split(".").pop() ?? p.id,
      active: open === "mods" && focus === p.id,
      onOpen: () => {
        model.modFocus.set(p.id)
        openPage("mods")
      },
    }))
  return [
    ...shown.map((item) => ({
      id: item.id,
      label: nav[item.label],
      active: open === item.id,
      onOpen: () => openPage(item.id),
    })),
    ...modRows,
    {
      id: MODS_NAV.id,
      label: nav[MODS_NAV.label],
      active: open === "mods" && focus === null,
      onOpen: () => {
        model.modFocus.set(null)
        openPage("mods")
      },
    },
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
  const focus = useStore(model.modFocus)
  return current === "kanban" && installed.has("kanban") ? (
    <KanbanView model={model} />
  ) : current === "routines" ? (
    <RoutinesView model={model} />
  ) : current === "issues" && installed.has("issues") ? (
    <IssuesView model={model} />
  ) : current === "mods" ? (
    <>
      {focus === null && <ModsManager model={model} />}
      <ModsView model={model} />
    </>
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
