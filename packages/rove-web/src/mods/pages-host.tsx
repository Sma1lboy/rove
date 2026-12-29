import { modRailRows } from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import type { IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { type MouseEvent, type ReactNode, Suspense, memo } from "react"
import { useChatsDown } from "../connectors/chat-health.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { railHidden, railHideItem } from "../rail/rail-hidden.ts"
import { openConnectors, openPage, openSpace } from "../shell/layout.ts"
import {
  BotsView,
  CompareView,
  ConnectorsView,
  InboxPage,
  IssuesView,
  KanbanView,
  ModsView,
  MorePage,
  RoutinesView,
  SessionsView,
  SpaceView,
  UpdateView,
  UsageView,
} from "../shell/lazy-views.tsx"
import { inSidebar } from "../spaces/pinned/pin-menu.ts"
import { spaceMenu } from "../spaces/pinned/space-menu.tsx"
import { SpaceIcon } from "../spaces/space-icon.tsx"
import { spacesOf } from "../spaces/space-list.ts"
import { useStore } from "../store.ts"
import { type MenuItem, type PageId, botGroupFocus, modFocus, openMenu, page, spaceFocus, startNewTask } from "../ui.ts"
import { RailNavRow } from "../ui/rail/rail-nav.tsx"
import { Page, PageEmpty } from "../ui/shell/page-frame.tsx"
import { RAIL_NAV, RAIL_NAV_BADGE, RAIL_NAV_CUE } from "../ui/shell/page.ts"
import { modsKnown } from "./installed-mods.ts"
import { useCopy } from "./pages-kit.ts"

interface NavItem {
  readonly id: PageId & ("kanban" | "routines" | "issues" | "mods")
  readonly label: "kanban" | "automations" | "issues" | "mods"
  readonly icon: IconName
  readonly mod?: "kanban" | "issues"
}

const MODS_NAV: NavItem = { id: "mods", label: "mods", icon: "apps" }

const NAV: readonly NavItem[] = [
  { id: "kanban", label: "kanban", icon: "layout-kanban", mod: "kanban" },
  { id: "routines", label: "automations", icon: "repeat" },
  { id: "issues", label: "issues", icon: "circle-dot", mod: "issues" },
]

export interface PageLink {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly mark?: (size: "md" | "lg") => ReactNode
  readonly active: boolean
  readonly onOpen: () => void
  readonly menu?: () => readonly MenuItem[]
}

export const usePageNav = (model: AppModel): PageLink[] => {
  const hidden = useStore(railHidden)
  return useEveryPage(model).filter((link) => !hidden.includes(link.id))
}

export const useHiddenPages = (model: AppModel): PageLink[] => {
  const hidden = useStore(railHidden)
  return useEveryPage(model).filter((link) => link.menu && hidden.includes(link.id))
}

function useEveryPage(model: AppModel): PageLink[] {
  const { nav } = useCopy()
  const open = useStore(page)
  const focus = useStore(modFocus)
  const installed = useStore(model.installedMods)
  const mods = modRailRows(useStore(model.mods))
  const spaces = useStore(spacesOf(model.client)) ?? []
  const space = useStore(spaceFocus)
  const group = useStore(botGroupFocus)
  const focused = mods.some((mod) => mod.mod === focus)
  const openMods = (mod: string | null) => () => {
    modFocus.set(mod)
    openPage("mods")
  }
  return [
    {
      id: "bots",
      label: t("bots.manager"),
      icon: "ghost" as const,
      active: open === "bots" && !group,
      onOpen: () => openPage("bots"),
    },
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
              icon: "plug-connected" as const,
              active: open === "connectors",
              onOpen: () => openConnectors(),
            },
          ]
        : []),
    ]),
    ...spaces.filter(inSidebar).map((info) => ({
      id: `space:${info.space}`,
      label: info.title,
      icon: "planet" as const,
      mark: (size: "md" | "lg") => <SpaceIcon icon={info.icon} size={size} />,
      active: open === "space" && space === info.space,
      onOpen: () => openSpace(info.space),
      menu: () => spaceMenu(model, info),
    })),
    ...mods.map((mod) => ({
      id: `mod:${mod.mod}`,
      label: mod.name,
      icon: "puzzle" as const,
      active: open === "mods" && focus === mod.mod,
      onOpen: openMods(mod.mod),
      menu: () => [railHideItem(`mod:${mod.mod}`, mod.name)],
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

export const linkMenu = ({ menu }: Pick<PageLink, "menu">) => menu && ((e: MouseEvent) => openMenu(e, menu()))

export function PhoneBotsLink() {
  return (
    <div className={RAIL_NAV}>
      <RailNavRow icon="ghost" onSelect={() => openPage("bots")}>
        {t("bots.manager")}
      </RailNavRow>
    </div>
  )
}

export const PageNav = memo(function PageNav({ model }: { model: AppModel }) {
  const settled = useStore(model.tasks) !== null || modsKnown(model.client)
  const items = usePageNav(model).filter((item) => settled || item.id === "bots")
  const chatsDown = useChatsDown(model.client)
  return (
    <div className={RAIL_NAV}>
      <RailNavRow plus icon="edit-box" onSelect={() => startNewTask()}>
        {t("rail.newTask")}
      </RailNavRow>
      {items.map((item) => (
        <RailNavRow
          key={item.id}
          icon={item.icon}
          mark={item.mark?.("md")}
          active={item.active}
          onSelect={item.onOpen}
          onContextMenu={linkMenu(item)}
        >
          {item.label}
          {item.id === "bots" && <span className={RAIL_NAV_BADGE}>{t("bots.beta")}</span>}
          {item.id === "connectors" && chatsDown && (
            <span className={RAIL_NAV_CUE} title={chatsDown}>
              {t("rail.connectorCue")}
            </span>
          )}
        </RailNavRow>
      ))}
    </div>
  )
})

export function PagesHost({ model, page: current }: { model: AppModel; page: PageId }) {
  const installed = useStore(model.installedMods)
  const copy = useCopy()
  const off = modsKnown(model.client) && NAV.find((item) => item.id === current && item.mod && !installed.has(item.mod))
  const content =
    current === "bots" ? (
      <BotsView model={model} />
    ) : off ? (
      <Page title={copy.nav[off.label]}>
        <PageEmpty action={{ label: t("mods.manage.openMods"), onClick: () => openPage("mods") }}>
          {t("mods.manage.pageOff", { name: copy.nav[off.label] })}
        </PageEmpty>
      </Page>
    ) : current === "kanban" ? (
      <KanbanView model={model} />
    ) : current === "routines" ? (
      <RoutinesView model={model} />
    ) : current === "issues" ? (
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
    ) : current === "space" ? (
      <SpaceView model={model} />
    ) : current === "inbox" ? (
      <InboxPage model={model} />
    ) : current === "more" ? (
      <MorePage model={model} />
    ) : current === "update" ? (
      <UpdateView client={model.client} />
    ) : null
  return content ? <Suspense fallback={null}>{content}</Suspense> : null
}
