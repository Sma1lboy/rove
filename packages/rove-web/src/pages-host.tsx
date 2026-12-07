import { modRailRows } from "@sma1lboy/rove-core/lib/mods-core.ts"
import {
  IconApps,
  IconCircleDot,
  IconEdit,
  IconGhost2,
  IconLayoutKanban,
  IconPlugConnected,
  IconPuzzle,
  IconRepeat,
  type Icon as TablerIcon,
} from "@tabler/icons-react"
import { Suspense, memo, useEffect } from "react"
import { openNewBot } from "./bots-dialog.tsx"
import { warmBotParts } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { openConnectors, openPage } from "./layout.ts"
import {
  CompareView,
  ConnectorsView,
  IssuesView,
  KanbanView,
  ModsView,
  RoutinesView,
  SessionsView,
  UpdateView,
  UsageView,
} from "./lazy-views.tsx"
import type { AppModel } from "./model.ts"
import { useCopy } from "./pages-kit.ts"
import { useStore } from "./store.ts"
import { type PageId, modFocus, page, startNewTask } from "./ui.ts"
import { RAIL_NAV, RAIL_NAV_BADGE } from "./ui/page.ts"
import { RailNavRow } from "./ui/rail-nav.tsx"

interface NavItem {
  readonly id: PageId & ("kanban" | "routines" | "issues" | "mods")
  readonly label: "kanban" | "automations" | "issues" | "mods"
  readonly icon: TablerIcon
  readonly mod?: "kanban" | "issues"
}

const MODS_NAV: NavItem = { id: "mods", label: "mods", icon: IconApps }

const NAV: readonly NavItem[] = [
  { id: "kanban", label: "kanban", icon: IconLayoutKanban, mod: "kanban" },
  { id: "routines", label: "automations", icon: IconRepeat },
  { id: "issues", label: "issues", icon: IconCircleDot, mod: "issues" },
]

export function usePageNav(
  model: AppModel,
): { id: string; label: string; icon: TablerIcon; active: boolean; onOpen: () => void }[] {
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
      {
        id: item.id,
        label: nav[item.label],
        icon: item.icon,
        active: open === item.id,
        onOpen: () => openPage(item.id),
      },
      ...(item.id === "routines"
        ? [
            {
              id: "connectors",
              label: t("settings.sections.connectors"),
              icon: IconPlugConnected,
              active: open === "connectors",
              onOpen: () => openConnectors(),
            },
          ]
        : []),
    ]),
    ...mods.map((mod) => ({
      id: `mod:${mod.plugin}`,
      label: mod.name,
      icon: IconPuzzle,
      active: open === "mods" && focus === mod.plugin,
      onOpen: openMods(mod.plugin),
    })),
    {
      id: MODS_NAV.id,
      label: nav[MODS_NAV.label],
      icon: MODS_NAV.icon,
      active: open === "mods" && !focused,
      onOpen: openMods(null),
    },
  ]
}

export const PageNav = memo(function PageNav({ model }: { model: AppModel }) {
  const items = usePageNav(model)
  useEffect(() => {
    const timer = setTimeout(warmBotParts, 1200)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className={RAIL_NAV}>
      <RailNavRow plus icon={IconEdit} onSelect={() => startNewTask()}>
        {t("rail.newTask")}
      </RailNavRow>
      <RailNavRow icon={IconGhost2} onSelect={() => openNewBot(model)}>
        {t("bots.manager")}
        <span className={RAIL_NAV_BADGE}>{t("bots.beta")}</span>
      </RailNavRow>
      {items.map((item) => (
        <RailNavRow key={item.id} icon={item.icon} active={item.active} onSelect={item.onOpen}>
          {item.label}
        </RailNavRow>
      ))}
    </div>
  )
})

export function PagesHost({ model, page: current }: { model: AppModel; page: PageId }) {
  const installed = useStore(model.installedMods)
  const content =
    current === "kanban" && installed.has("kanban") ? (
      <KanbanView model={model} />
    ) : current === "routines" ? (
      <RoutinesView model={model} />
    ) : current === "issues" && installed.has("issues") ? (
      <IssuesView model={model} />
    ) : current === "mods" ? (
      <ModsView model={model} />
    ) : current === "connectors" ? (
      <ConnectorsView model={model} />
    ) : current === "compare" ? (
      <CompareView model={model} />
    ) : current === "usage" ? (
      <UsageView model={model} />
    ) : current === "sessions" ? (
      <SessionsView model={model} />
    ) : current === "update" ? (
      <UpdateView client={model.client} />
    ) : null
  return content ? <Suspense fallback={null}>{content}</Suspense> : null
}
