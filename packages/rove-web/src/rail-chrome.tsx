/**
 * What frames the Tasks rail and the workspace: the rail's drag edge, the top-left fold / back /
 * forward bar, the narrow layout's `‹ Tasks` bar and `↩ Recent` row
 * (TUI `sidebar-resize-grip`, `collapse-button`, `narrow-back-bar`).
 */

import { type PointerEvent, useRef, useState } from "react"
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
import { useStore } from "./store.ts"
import { dragLayout } from "./ui.ts"
import { GlassButton } from "./ui/nav-button.tsx"
import { ICON_BUTTON_DOT, RAIL_BAR, iconButton } from "./ui/panel.ts"
import { PhoneBar } from "./ui/phone.tsx"
import { RefreshRoveButton } from "./ui/refresh-rove-button.tsx"
import { ResizeGrip } from "./ui/resize-grip.tsx"
import { GLYPH, ROW_TITLE, rowClass } from "./ui/row.ts"
import { PickSheet } from "./ui/sheet.tsx"
import { NARROW_VIEW_ICON } from "./ui/shell.ts"

/** Two releases closer together than this are one double-click. */
const DOUBLE_CLICK_MS = 400

/** The rail's right edge: drag to pin a width, click to fold the rail, double-click to go back to the automatic width. */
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
    // A drag is never half of a double-click.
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
      // A lone click folds once it can no longer be the first half of a double-click.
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

/** The rail's and the side panel's toggle icon: a window with the pane's side divided off. */
export function PaneIcon({ side }: { side: "left" | "right" }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" />
      <path d={side === "left" ? "M6 2.5v11" : "M10 2.5v11"} />
    </svg>
  )
}

/**
 * Top left of the page, folded or not, as Claude Desktop's title bar: fold the rail, then back and
 * forward. It never moves, so the rail slides away from under it; folded, a dot on the fold says a
 * hidden task needs you. Mouse only, as the TUI's (a chord is the owner's call).
 */
export function RailBar({ model, hidden = false }: { model: AppModel; hidden?: boolean }) {
  useLocale()
  const nav = useStore(navState)
  const folded = useStore(railFolded)
  const payload = useStore(model.tasks)
  const live = (place: NavPlace) => isLive(model, place)
  const fold = folded ? t("layout.railUnfold") : t("layout.railFold")
  const waiting = folded && (payload?.tasks ?? []).some(needsPerson)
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
    // The bar sits over a peeking rail's top: crossing it keeps the peek open rather than opening one.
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
        <PaneIcon side="left" />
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
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M10 3.5 5.5 8l4.5 4.5" />
        </svg>
      </button>
      <button
        type="button"
        className={iconButton()}
        title={t("layout.navForward")}
        aria-label={t("layout.navForward")}
        disabled={step(nav, 1, live) < 0}
        onClick={() => go(model, 1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5" />
        </svg>
      </button>
    </div>
  )
}

const TERMINAL_ICON = (
  <path d="M3 3.5h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4.5 6.5 6.5 8l-2 1.5M8 10h3" />
)

// Chat leads the panel kinds here: the desktop opens it from the side panel's + menu, the phone only from this sheet.
/** What a session shows on a phone: the terminal, then the side panel's kinds. */
export const VIEWS = ["terminal", "chat", ...LAUNCHED_KINDS] as const
export const viewName = (id: NarrowView): string => (id === "terminal" ? t("layout.narrowTerminal") : t(`panel.${id}`))

/** Puts `view` of the session on the phone's screen, opening its panel column when it has none. */
export function showNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  if (view !== "terminal") showPanel(taskId, view)
  pickNarrowView(taskId, tabId, view)
}

/**
 * Narrow layout, content panel: the way back to the list the viewport has no room to show beside it.
 * In a task it names the task; one button shows the view on screen and opens a sheet of the others (the terminal and the desktop's right-column panels).
 */
export function NarrowBackBar({
  client,
  taskId,
  tabId = null,
  title,
}: { client: BridgeClient; taskId?: string; tabId?: string | null; title?: string }) {
  useLocale()
  const view = useStore(narrowView)
  const [picking, setPicking] = useState(false)
  return (
    <PhoneBar back={{ label: workspaceText("narrowBack"), onClick: backToTasks }} title={title}>
      {taskId && (
        <GlassButton
          size="nav"
          kind="view"
          label={`${t("layout.narrowViews")}: ${viewName(view)}`}
          onClick={() => setPicking(true)}
        >
          <svg className={NARROW_VIEW_ICON} viewBox="0 0 16 16" aria-hidden="true">
            {view === "terminal" ? TERMINAL_ICON : ICONS[view]}
          </svg>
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

/** Narrow layout, list panel: one click back into the task the content panel was showing (TUI `RecentJumpRow`). */
export function RecentRow({ title }: { title: string }) {
  useLocale()
  return (
    <button type="button" className={rowClass({})} onClick={enterWorkspace}>
      <span className={`${GLYPH} font-bold text-accent`}>↩</span>
      <span className={ROW_TITLE}>{tasksText("recentJump", { title })}</span>
    </button>
  )
}
