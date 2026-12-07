import {
  IconFileDiff,
  IconFolder,
  IconGauge,
  IconMessageCircle,
  IconMoodSmile,
  IconPlus,
  IconWorld,
  type Icon as TablerIcon,
} from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import {
  type BrowserColumn,
  type BrowserTab,
  activateTab,
  browserHost,
  browserUrl,
  closeOtherTabs,
  newTab,
} from "./browser-tabs.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { PanelKind } from "./panel-model.ts"
import { closeBrowserTab, editBrowserColumn } from "./panel-state.ts"
import { openMenu } from "./rail-view.tsx"
import type { MenuItem } from "./ui.ts"
import { Mark } from "./ui/glyph.tsx"
import { PTABS, PTABS_BOX, PTAB_LABEL, iconButton, ptabClass, ptabCloseClass, ptabMainClass } from "./ui/panel.ts"

export const ICONS: Record<PanelKind, TablerIcon> = {
  chat: IconMessageCircle,
  files: IconFolder,
  diff: IconFileDiff,
  browser: IconWorld,
  quota: IconGauge,
  bot: IconMoodSmile,
}

function label(tab: BrowserTab): string {
  const url = browserUrl(tab)
  return url ? browserHost(url) : t("panel.browser")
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
  const items: MenuItem[] = [{ label: t("panel.close"), section: "close", run: () => closeBrowserTab(taskId, tab.id) }]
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
  const compact = room > 0 && !tabsFit(column.tabs.map(label), room - NEW_TAB_PX)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `active`, the tab count and compaction are what move the shown tab
  useEffect(() => {
    strip.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [column.active, column.tabs.length, compact])

  return (
    <div className={PTABS_BOX} ref={box}>
      <div className={PTABS} role="tablist" aria-label={t("panel.tabs")} ref={strip}>
        {column.tabs.map((tab) => {
          const active = tab.id === column.active
          return (
            <div
              key={tab.id}
              role="presentation"
              className={ptabClass({ active, compact })}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault()
              }}
              onAuxClick={(e) => {
                if (e.button !== 1) return
                e.preventDefault()
                closeBrowserTab(taskId, tab.id)
              }}
              onContextMenu={(e) => openMenu(e, tabMenu(taskId, column, tab))}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className={ptabMainClass(active)}
                title={browserUrl(tab) || label(tab)}
                onClick={() => editBrowserColumn(taskId, (col) => activateTab(col, tab.id))}
              >
                <span className={PTAB_LABEL}>{label(tab)}</span>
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
        })}
      </div>
      <button
        type="button"
        className={iconButton({ tool: true })}
        title={t("panel.new")}
        aria-label={t("panel.new")}
        onClick={() => editBrowserColumn(taskId, newTab)}
      >
        <IconPlus aria-hidden="true" />
      </button>
    </div>
  )
}
