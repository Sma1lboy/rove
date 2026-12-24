import { DndContext, useDraggable } from "@dnd-kit/core"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { type MouseEvent, useEffect, useRef, useState } from "react"
import {
  type BrowserColumn,
  type BrowserTab,
  activateTab,
  browserHost,
  browserTabLabel,
  browserUrl,
  closeOtherTabs,
  moveTab,
  newTab,
} from "../browser/browser-tabs.ts"
import { browserPanelKey, nativeTabTitles } from "../browser/desktop-browser.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useStore } from "../store.ts"
import { type MenuItem, openMenu } from "../ui.ts"
import { PTABS, PTABS_BOX, PTAB_LABEL, ptabClass, ptabCloseClass, ptabMainClass } from "../ui/shell/panel.ts"
import type { PanelKind } from "./panel-model.ts"
import { closeBrowserTab, editBrowserColumn } from "./panel-state.ts"
import { type TabPlace, useTabDrag } from "./panel-tabs-drag.ts"

export const ICONS: Record<PanelKind, IconName> = {
  chat: "message-circle",
  files: "folder",
  diff: "file-diff",
  browser: "world",
  quota: "gauge",
  bot: "mood-smile",
}

function labelFor(
  taskId: string,
  tab: BrowserTab,
  titles: Readonly<Record<string, string>>,
  duplicateHosts: ReadonlySet<string>,
): string {
  const url = browserUrl(tab)
  if (!url) return t("panel.browser")
  const title = titles[browserPanelKey(taskId, tab.id)]
  const host = browserHost(url)
  return browserTabLabel(url, title, duplicateHosts.has(host)) || t("panel.browser")
}

const COLUMN_PX = 7.3
const TAB_CHROME_PX = 22
const TAB_MAX_PX = 160
const TAB_GAP_PX = 2
const NEW_TAB_PX = 24

export function tabsFit(labels: readonly string[], width: number): boolean {
  let total = 0
  for (const text of labels) {
    let columns = 0
    for (const ch of text) columns += (ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1
    total += Math.min(TAB_MAX_PX, TAB_CHROME_PX + columns * COLUMN_PX) + TAB_GAP_PX
  }
  return total <= width
}

function tabMenu(taskId: string, column: BrowserColumn, tab: BrowserTab): MenuItem[] {
  const items: MenuItem[] = []
  const at = column.tabs.indexOf(tab)
  const move = (to: number) => () => editBrowserColumn(taskId, (col) => moveTab(col, tab.id, to))
  if (at > 0) items.push({ label: t("panel.moveLeft"), section: "move", run: move(at - 1) })
  if (at < column.tabs.length - 1) items.push({ label: t("panel.moveRight"), section: "move", run: move(at + 1) })
  items.push({ label: t("panel.close"), section: "close", run: () => closeBrowserTab(taskId, tab.id) })
  if (column.tabs.length > 1) {
    items.push({
      label: t("panel.closeOthers"),
      section: "close",
      run: () => editBrowserColumn(taskId, (col) => closeOtherTabs(col, tab.id)),
    })
  }
  return items
}

export function BrowserTabStrip({ taskId, column }: { taskId: string; column: BrowserColumn }) {
  useLocale()
  const titles = useStore(nativeTabTitles)
  const box = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setRoom(entry?.contentRect.width ?? 0))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const hostCounts = new Map<string, number>()
  for (const tab of column.tabs) {
    const url = browserUrl(tab)
    if (!url) continue
    const host = browserHost(url)
    hostCounts.set(host, (hostCounts.get(host) ?? 0) + 1)
  }
  const duplicateHosts = new Set<string>()
  for (const [host, count] of hostCounts) {
    if (count > 1) duplicateHosts.add(host)
  }
  const labels = column.tabs.map((tab) => labelFor(taskId, tab, titles, duplicateHosts))
  const compact = room > 0 && !tabsFit(labels, room - NEW_TAB_PX)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `active`, the tab count and compaction are what move the shown tab
  useEffect(() => {
    strip.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [column.active, column.tabs.length, compact])

  const drag = useTabDrag(
    strip,
    column.tabs.map((tab) => tab.id),
    TAB_GAP_PX,
    (id, to) => editBrowserColumn(taskId, (col) => moveTab(col, id, to)),
  )

  return (
    <div className={PTABS_BOX} ref={box}>
      <DndContext {...drag.context}>
        <div className={PTABS} role="tablist" aria-label={t("panel.tabs")} ref={strip}>
          {column.tabs.map((tab, i) => (
            <StripTab
              key={tab.id}
              taskId={taskId}
              tab={tab}
              text={labels[i] ?? t("panel.browser")}
              active={tab.id === column.active}
              compact={compact}
              dragging={drag.active}
              place={drag.place(tab.id)}
              onMenu={(e) => {
                drag.cancel()
                openMenu(e, tabMenu(taskId, column, tab))
              }}
            />
          ))}
        </div>
      </DndContext>
      <button
        type="button"
        className={iconButton({ tool: true })}
        title={t("panel.new")}
        aria-label={t("panel.new")}
        onClick={() => editBrowserColumn(taskId, newTab)}
      >
        <Icon name="add" />
      </button>
    </div>
  )
}

function StripTab(props: {
  taskId: string
  tab: BrowserTab
  text: string
  active: boolean
  compact: boolean
  dragging: boolean
  place: TabPlace
  onMenu: (e: MouseEvent) => void
}) {
  const { taskId, tab, text, active, place } = props
  const grip = useDraggable({ id: tab.id })
  const dx = place.at(grip.transform?.x ?? 0)
  return (
    <div
      role="presentation"
      ref={grip.setNodeRef}
      data-tab={tab.id}
      data-lifted={place.lifted ? "" : undefined}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      className={ptabClass({ active, compact: props.compact, dragging: props.dragging })}
      {...grip.listeners}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault()
        else grip.listeners?.onMouseDown?.(e)
      }}
      onAuxClick={(e) => {
        if (e.button !== 1) return
        e.preventDefault()
        closeBrowserTab(taskId, tab.id)
      }}
      onContextMenu={props.onMenu}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        aria-label={browserUrl(tab) || text}
        className={ptabMainClass(active)}
        onClick={() => editBrowserColumn(taskId, (col) => activateTab(col, tab.id))}
      >
        <span className={PTAB_LABEL}>{text}</span>
      </button>
      <button
        type="button"
        className={ptabCloseClass(active)}
        aria-label={t("panel.close")}
        tabIndex={-1}
        onClick={() => closeBrowserTab(taskId, tab.id)}
      >
        <Mark is="close" />
      </button>
    </div>
  )
}
