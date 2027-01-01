import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton, PhoneBar } from "@sma1lboy/rove-ui/phone.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { PickSheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { type MouseEvent, type ReactNode, memo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { openGroup, useGroups } from "../bots/bot-groups.ts"
import type { BridgeClient } from "../bridge.ts"
import { AddressCancel, AddressSlot, addressEdit } from "../browser/address/address-slot.tsx"
import { macHost, useMacToolbar } from "../desktop/mac-host.ts"
import { t, useLocale } from "../i18n/index.ts"
import { tasksText } from "../keys/keymap-text.ts"
import { useEveryRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { ICONS } from "../panels/panel-icons.ts"
import { LAUNCHED_KINDS, type NarrowView, narrowView, pickNarrowView } from "../panels/panel-layout.ts"
import { showPanel } from "../panels/panel-state.ts"
import { type NavPlace, backLabel, go, isLive, linkBack, narrowBack, navState, step } from "../shell/nav-history.ts"
import { useStore } from "../store.ts"
import { dragLayout } from "../ui.ts"
import { PHONE_HEAD_ROW, PhoneBarTitle, PhonePageHead } from "../ui/phone/phone.tsx"
import { RefreshRoveButton } from "../ui/rail/refresh-rove-button.tsx"
import { GLYPH, ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { ICON_BUTTON_DOT, RAIL_BAR } from "../ui/shell/panel.ts"
import { RAIL_GRIP } from "../ui/shell/shell.ts"
import { lastGroup } from "./phone-return.ts"
import { withOpenAsks } from "./rail-asks.ts"
import { needsPerson } from "./rail-glyphs.ts"
import {
  RAIL_DEFAULT_PX,
  RAIL_MIN_PX,
  clampRailWidth,
  foldFromEdge,
  peekRail,
  railFolded,
  railPeek,
  railWidth,
} from "./rail-layout.ts"

const BESIDE = ":scope > main [data-blocks], :scope > main > [data-group-chat]"

export function RailGrip({ rail }: { rail: React.RefObject<HTMLElement | null> }) {
  useLocale()
  const from = useRef<{ width: number; kept: number | null }>({ width: 0, kept: null })
  const pressedAt = useRef(0)
  const width = useStore(railWidth)
  const measured = () =>
    rail.current?.getBoundingClientRect().width ?? clampRailWidth(railWidth.get() ?? RAIL_DEFAULT_PX)
  return (
    <ResizeGrip
      edge="right"
      className={RAIL_GRIP}
      beside={(grip) => grip.parentElement?.querySelector(BESIDE)}
      title={t("layout.railResize")}
      aria-valuenow={Math.round(width ?? RAIL_DEFAULT_PX)}
      aria-valuemin={RAIL_MIN_PX}
      onResizeStart={() => {
        from.current = { width: measured(), kept: railWidth.get() }
        dragLayout(true)
      }}
      onResize={(dx) => railWidth.set(clampRailWidth(from.current.width + dx))}
      onResizeEnd={(how) => {
        if (how === "press") return foldFromEdge(pressedAt.current)
        if (how === "cancel") railWidth.set(from.current.kept)
        dragLayout(false)
      }}
      onNudge={(dx) => railWidth.set(clampRailWidth((railWidth.get() ?? measured()) + dx))}
      onPointerDown={(e) => {
        pressedAt.current = e.clientX
      }}
    />
  )
}

export const RailBar = memo(function RailBar({ model, hidden = false }: { model: AppModel; hidden?: boolean }) {
  useLocale()
  const nav = useStore(navState)
  const folded = useStore(railFolded)
  const hasWaiting = withOpenAsks(useEveryRow(model), useStore(model.tasks)?.gates).some(needsPerson)
  const live = (place: NavPlace) => isLive(model, place)
  const fold = folded ? t("layout.railUnfold") : t("layout.railFold")
  const waiting = folded && hasWaiting
  useMacToolbar(
    folded,
    waiting,
    step(nav, -1, live) >= 0,
    step(nav, 1, live) >= 0,
    (n) => go(model, n < 0 ? -1 : 1),
    () => railFolded.set(!folded),
  )
  if (macHost || hidden) return null
  return (
    <div
      className={RAIL_BAR}
      onMouseEnter={() => folded && railPeek.get() && peekRail(true)}
      onMouseLeave={() => folded && railPeek.get() && peekRail(false)}
    >
      <button
        type="button"
        className={iconButton()}
        title={fold}
        aria-label={fold}
        onClick={() => railFolded.set(!folded)}
      >
        <Icon name="layout-sidebar" size="md" />
        {waiting && <span className={ICON_BUTTON_DOT} />}
      </button>
      <button
        type="button"
        className={iconButton()}
        title={t("layout.navBack")}
        aria-label={t("layout.navBack")}
        disabled={step(nav, -1, live) < 0}
        onClick={() => go(model, -1)}
      >
        <Icon name="chevron-left" size="md" />
      </button>
      <button
        type="button"
        className={iconButton()}
        title={t("layout.navForward")}
        aria-label={t("layout.navForward")}
        disabled={step(nav, 1, live) < 0}
        onClick={() => go(model, 1)}
      >
        <Icon name="chevron-right" size="md" />
      </button>
    </div>
  )
})

export const VIEWS = ["terminal", ...LAUNCHED_KINDS] as const
export const narrowViewsFor = (bot = false, noRepo = false): readonly NarrowView[] =>
  VIEWS.filter((id) => !(noRepo && id === "diff") && (bot ? id !== "chat" && id !== "quota" : id !== "bot"))
export const viewName = (id: NarrowView): string => (id === "terminal" ? t("layout.narrowTerminal") : t(`panel.${id}`))

export function showNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  if (view !== "terminal") showPanel(taskId, view)
  pickNarrowView(taskId, tabId, view)
}

export function NarrowBackBar({
  client,
  taskId,
  tabId = null,
  isBot = false,
  noRepo = false,
  title,
  onTitle,
  action,
  extra,
  center,
  onBack = narrowBack,
  root = false,
  page = false,
  address = false,
}: {
  client: BridgeClient
  taskId?: string
  tabId?: string | null
  isBot?: boolean
  noRepo?: boolean
  title?: string
  onTitle?: (e: MouseEvent) => void
  action?: ReactNode
  extra?: ReactNode
  center?: ReactNode
  onBack?: () => void
  root?: boolean
  page?: boolean
  address?: boolean
}) {
  useLocale()
  const view = useStore(narrowView)
  const editing = useStore(addressEdit)
  const [picking, setPicking] = useState(false)
  useStore(navState)
  useStore(linkBack)
  const viewIcon = view === "terminal" ? "terminal" : ICONS[view]
  if (root)
    return (
      <>
        <PhonePageHead />
        <div className={`pointer-events-none flex justify-end px-1 *:pointer-events-auto ${PHONE_HEAD_ROW}`}>
          <RefreshRoveButton client={client} />
        </div>
      </>
    )
  const bar = (
    <PhoneBar
      back={{ label: backLabel(), onClick: onBack, ...(address && { away: editing !== null }) }}
      title={center || onTitle || address ? undefined : title}
      center={center}
    >
      {onTitle && title && <PhoneBarTitle title={title} onMenu={onTitle} />}
      {address && <AddressSlot name={title} />}
      {address && editing ? <AddressCancel cancel={editing.cancel} /> : action}
      {!action && extra}
      {taskId && !action && (
        <GlassButton
          kind="view"
          label={`${t("layout.narrowViews")}: ${viewName(view)}`}
          onClick={() => setPicking(true)}
        >
          <Icon name={viewIcon} size="lg" />
        </GlassButton>
      )}
      {taskId && picking && (
        <PickSheet
          title={t("layout.narrowViews")}
          value={view}
          picks={narrowViewsFor(isBot, noRepo).map((id) => ({ value: id, label: viewName(id) }))}
          onPick={(id) => showNarrowView(taskId, tabId, id)}
          onClose={() => setPicking(false)}
        />
      )}
      <RefreshRoveButton client={client} />
    </PhoneBar>
  )
  if (!page) return bar
  return (
    <>
      <PhonePageHead />
      <div className={PHONE_HEAD_ROW}>{bar}</div>
    </>
  )
}

export function PhoneRecent(props: { model: AppModel; task: TaskRow | null; open: (taskId: string) => void }) {
  const last = useStore(lastGroup)
  const groups = useGroups(props.model).value?.groups
  const group = last ? groups?.find((row) => row.id === last) : undefined
  if (group) return <RecentRow title={group.name} onOpen={() => openGroup(group.id)} />
  const { task } = props
  return task && <RecentRow title={task.title} onOpen={() => props.open(task.id)} />
}

function RecentRow({ title, onOpen }: { title: string; onOpen: () => void }) {
  useLocale()
  return (
    <button type="button" className={`${rowClass({ size: "rail" })} narrow:px-4`} data-recent="" onClick={onOpen}>
      <span className={`${GLYPH} font-bold text-primary`}>
        <Mark is="jump" />
      </span>
      <span className={ROW_TITLE}>{tasksText("recentJump", { title })}</span>
    </button>
  )
}
