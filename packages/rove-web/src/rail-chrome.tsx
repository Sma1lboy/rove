import { IconChevronLeft, IconChevronRight, IconLayoutSidebar, IconTerminal2 } from "@tabler/icons-react"
import { type PointerEvent, type ReactNode, memo, useRef, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { t, useLocale } from "./i18n/index.ts"
import { tasksText, workspaceText } from "./keymap-text.ts"
import { backToTasks, enterWorkspace } from "./layout.ts"
import { macHost, useMacToolbar } from "./mac-host.ts"
import type { AppModel } from "./model.ts"
import { type NavPlace, go, isLive, navState, step } from "./nav-history.ts"
import { LAUNCHED_KINDS, type NarrowView, narrowView, pickNarrowView } from "./panel-layout.ts"
import { showPanel } from "./panel-state.ts"
import { ICONS } from "./panel-tabs.tsx"
import { needsPerson } from "./rail-glyphs.ts"
import { clampRailWidth, peekRail, railFolded, railPeek, railWidth } from "./rail-layout.ts"
import { useSelector, useStore } from "./store.ts"
import { dragLayout } from "./ui.ts"
import { Mark } from "./ui/glyph.tsx"
import { GlassButton } from "./ui/nav-button.tsx"
import { ICON_BUTTON_DOT, RAIL_BAR, iconButton } from "./ui/panel.ts"
import { PhoneBar } from "./ui/phone.tsx"
import { RefreshRoveButton } from "./ui/refresh-rove-button.tsx"
import { ResizeGrip } from "./ui/resize-grip.tsx"
import { GLYPH, ROW_TITLE, rowClass } from "./ui/row.ts"
import { PickSheet } from "./ui/sheet.tsx"
import { NARROW_VIEW_ICON } from "./ui/shell.ts"

const DOUBLE_CLICK_MS = 400

export function RailGrip({ rail }: { rail: React.RefObject<HTMLElement | null> }) {
  useLocale()
  const drag = useRef<{ x: number; width: number; moved: boolean } | null>(null)
  const lastUp = useRef(0)
  const fold = useRef<number | null>(null)
  const down = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, width: rail.current?.getBoundingClientRect().width ?? 0, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
    dragLayout(true)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const from = drag.current
    if (!from || e.clientX === from.x) return
    from.moved = true
    railWidth.set(clampRailWidth(from.width + e.clientX - from.x))
  }
  const up = () => {
    const from = drag.current
    drag.current = null
    if (!from) return
    if (from.moved) {
      lastUp.current = 0
      return
    }
    const now = Date.now()
    if (fold.current !== null) window.clearTimeout(fold.current)
    fold.current = null
    if (now - lastUp.current < DOUBLE_CLICK_MS) {
      lastUp.current = 0
      railWidth.set(null)
    } else {
      lastUp.current = now
      fold.current = window.setTimeout(() => railFolded.set(true), DOUBLE_CLICK_MS)
    }
  }
  return (
    <ResizeGrip
      edge="right"
      title={t("layout.railResize")}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onLostPointerCapture={() => dragLayout(false)}
    />
  )
}

export const RailBar = memo(function RailBar({ model, hidden = false }: { model: AppModel; hidden?: boolean }) {
  useLocale()
  const nav = useStore(navState)
  const folded = useStore(railFolded)
  const hasWaiting = useSelector(model.tasks, (payload) => (payload?.tasks ?? []).some(needsPerson))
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
        <IconLayoutSidebar aria-hidden="true" />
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
        <IconChevronLeft aria-hidden="true" />
      </button>
      <button
        type="button"
        className={iconButton()}
        title={t("layout.navForward")}
        aria-label={t("layout.navForward")}
        disabled={step(nav, 1, live) < 0}
        onClick={() => go(model, 1)}
      >
        <IconChevronRight aria-hidden="true" />
      </button>
    </div>
  )
})

export const VIEWS = ["terminal", ...LAUNCHED_KINDS] as const
export const viewName = (id: NarrowView): string => (id === "terminal" ? t("layout.narrowTerminal") : t(`panel.${id}`))

export function showNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  if (view !== "terminal") showPanel(taskId, view)
  pickNarrowView(taskId, tabId, view)
}

export function NarrowBackBar({
  client,
  taskId,
  tabId = null,
  title,
  action,
}: { client: BridgeClient; taskId?: string; tabId?: string | null; title?: string; action?: ReactNode }) {
  useLocale()
  const view = useStore(narrowView)
  const [picking, setPicking] = useState(false)
  const ViewIcon = view === "terminal" ? IconTerminal2 : ICONS[view]
  return (
    <PhoneBar back={{ label: workspaceText("narrowBack"), onClick: backToTasks }} title={title}>
      {action}
      {taskId && !action && (
        <GlassButton
          size="nav"
          kind="view"
          label={`${t("layout.narrowViews")}: ${viewName(view)}`}
          onClick={() => setPicking(true)}
        >
          <ViewIcon className={NARROW_VIEW_ICON} aria-hidden="true" />
        </GlassButton>
      )}
      {taskId && picking && (
        <PickSheet
          title={t("layout.narrowViews")}
          value={view}
          picks={VIEWS.map((id) => ({ value: id, label: viewName(id) }))}
          onPick={(id) => showNarrowView(taskId, tabId, id)}
          onClose={() => setPicking(false)}
        />
      )}
      <RefreshRoveButton client={client} />
    </PhoneBar>
  )
}

export function RecentRow({ title }: { title: string }) {
  useLocale()
  return (
    <button type="button" className={rowClass({ size: "rail" })} onClick={enterWorkspace}>
      <span className={`${GLYPH} font-bold text-primary`}>
        <Mark is="jump" />
      </span>
      <span className={ROW_TITLE}>{tasksText("recentJump", { title })}</span>
    </button>
  )
}
