/** @jsxImportSource @opentui/react */

import { type BoxRenderable, MouseButton, TextAttributes } from "@opentui/core"
import { approxCharCells, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { GlyphSet } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { isNarrowWidth } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import {
  TAB_STRIP_HIDE_SINGLE_KEY,
  TAB_STRIP_MODE_KEY,
  resolveTabStripMode,
  tabStripVisible,
} from "@sma1lboy/rove-core/state/prefs/tab-strip.ts"
import { tabTitle, visibleNativeStatus } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useEffect, useRef, useState } from "react"
import { rowStatusGlyph } from "../../../lib/row-status-glyph"
import { breathGlyph } from "../../../tui/lib/breathe"
import { DONE_PULSE_MS, sidebarTone } from "../../../tui/panes/sidebar/row-view"
import { toneColor } from "../../../tui/panes/sidebar/view-core"
import { useKV } from "../../context/kv"
import { type Theme, useTheme } from "../../context/theme"
import { useGlyphs } from "../../lib/use-glyphs"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { useSpinnerFrame } from "../../panes/sidebar/row-cards"
import { useRowStatusMap } from "../sidebar/row-status-sync"

export { tabTitle }

function landed(prev: TabStatus | undefined, next: TabStatus | undefined): boolean {
  if (prev?.kind !== "running" || next === undefined || next.kind === "running") return false
  return next.kind === "unseen" || next.state === "turn_complete"
}

function chipOf(theme: Theme, glyphs: GlyphSet, status: TabStatus | undefined, frame: number) {
  const mark = rowStatusGlyph(status, glyphs)
  const fg = mark.tone === "accent" ? theme.info : toneColor(theme, sidebarTone(mark.tone))
  return { glyph: mark.spinning ? breathGlyph(glyphs.spinner, frame) : mark.glyph, fg }
}

const TAB_CHROME_CELLS = 5
const MIN_TAB_TITLE_CELLS = 6

const ACTIVE_TAB_SIDES: ("top" | "left" | "right")[] = ["top", "left", "right"]

export interface TabStripProps {
  taskId: string
  tabs: readonly TerminalTab[]
  activeId: string
  onSelect: (tabId: string) => void
  onContextMenu?: (tabId: string, x: number, y: number) => void
  vendor: VendorId
  liveTitles: ReadonlyMap<string, string>
  turnVendors: ReadonlyMap<string, VendorId>
}

export function TabStrip(props: TabStripProps) {
  const kv = useKV()
  const size = useTerminalSize()
  const stripMode = resolveTabStripMode(
    kv.get(TAB_STRIP_MODE_KEY, undefined),
    kv.get(TAB_STRIP_HIDE_SINGLE_KEY, undefined),
  )
  const narrow = isNarrowWidth(size.width)
  if (!narrow && !tabStripVisible(stripMode, props.tabs.length)) return null
  return <TabStripBody {...props} narrow={narrow} dimsWidth={size.width} />
}

function TabStripBody(props: TabStripProps & { readonly narrow: boolean; readonly dimsWidth: number }) {
  const { theme } = useTheme()
  const glyphs = useGlyphs()
  const statuses = useRowStatusMap()[props.taskId]?.tabs
  const narrow = props.narrow
  const dims = { width: props.dimsWidth }

  const prevTurns = useRef(new Map<string, TabStatus>())
  const [pulsing, setPulsing] = useState<ReadonlySet<string>>(new Set())
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const now = statuses ?? {}
    for (const [tabId, status] of Object.entries(now)) {
      const prev = prevTurns.current.get(tabId)
      prevTurns.current.set(tabId, status)
      if (!landed(prev, status)) continue
      setPulsing((cur) => new Set(cur).add(tabId))
      const timer = setTimeout(() => {
        timers.current.delete(timer)
        setPulsing((cur) => {
          const next = new Set(cur)
          next.delete(tabId)
          return next
        })
      }, DONE_PULSE_MS)
      timers.current.add(timer)
    }
    for (const id of [...prevTurns.current.keys()]) if (!(id in now)) prevTurns.current.delete(id)
  }, [statuses])
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending) clearTimeout(timer)
    }
  }, [])

  const spinning = props.tabs.some((tab) => rowStatusGlyph(statuses?.[tab.id], glyphs).spinning)
  const frame = useSpinnerFrame(spinning)
  const entries = props.tabs.map((tab) => {
    const status = statuses?.[tab.id]
    const chip = chipOf(theme, glyphs, status, frame)
    const liveTitle = props.liveTitles.get(tab.id)
    const nativeStatusVisible = visibleNativeStatus(tab, props.vendor, props.turnVendors.get(tab.id), liveTitle)
    const chipShown = !nativeStatusVisible && status !== undefined
    const title = truncateEndCells(
      tabTitle(tab, props.vendor, liveTitle),
      Math.max(MIN_TAB_TITLE_CELLS, dims.width - TAB_CHROME_CELLS - (chipShown ? 2 : 0)),
      approxCharCells,
    )
    return { tab, chip, chipShown, title, cells: 4 + (chipShown ? 2 : 0) + displayWidth(title) }
  })
  const stripRef = useRef<BoxRenderable | null>(null)
  const [availCells, setAvailCells] = useState(0)
  const offsetRef = useRef(0)
  let activeStart = 0
  let activeEnd = 0
  let total = 0
  for (const entry of entries) {
    if (entry.tab.id === props.activeId) {
      activeStart = total
      activeEnd = total + entry.cells
    }
    total += entry.cells
  }
  let offset = offsetRef.current
  if (availCells > 0) {
    if (activeEnd - offset > availCells) offset = activeEnd - availCells
    if (activeStart < offset) offset = activeStart
    offset = Math.max(0, Math.min(offset, Math.max(0, total - availCells)))
  } else {
    offset = 0
  }
  offsetRef.current = offset

  if (narrow) {
    const activeIndex = Math.max(
      0,
      entries.findIndex((entry) => entry.tab.id === props.activeId),
    )
    const active = entries[activeIndex]
    if (!active) return null
    const counter = `${activeIndex + 1}/${entries.length}`
    const titleCells = Math.max(4, dims.width - 6 - (active.chipShown ? 2 : 0) - counter.length)
    const pulse = pulsing.has(active.tab.id)
    return (
      <box
        flexDirection="row"
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        gap={1}
        overflow="hidden"
        onMouseUp={(evt: { button: number; x: number; y: number }) => {
          if (evt.button === MouseButton.RIGHT) props.onContextMenu?.(active.tab.id, evt.x, evt.y)
        }}
      >
        {active.chipShown ? (
          <text fg={active.chip.fg} attributes={pulse ? TextAttributes.BOLD : undefined} wrapMode="none">
            {active.chip.glyph}
          </text>
        ) : null}
        <box flexDirection="row" flexShrink={1} paddingLeft={1} paddingRight={1} backgroundColor={theme.focusAccent}>
          <text fg={theme.selectedListItemText} attributes={TextAttributes.BOLD} wrapMode="none">
            {truncateEndCells(active.title, titleCells, approxCharCells)}
          </text>
        </box>
        <box flexGrow={1} />
        <text fg={theme.textMuted} wrapMode="none">
          {counter}
        </text>
      </box>
    )
  }

  return (
    <box
      ref={(r: BoxRenderable | null) => {
        stripRef.current = r
      }}
      flexDirection="row"
      flexShrink={0}
      paddingLeft={1}
      overflow="hidden"
      onSizeChange={() => setAvailCells(Math.max(0, (stripRef.current?.width ?? 0) - 1))}
    >
      <box flexDirection="row" gap={0} flexShrink={0} marginLeft={-offset}>
        {entries.map(({ tab, chip, chipShown, title }) => {
          const pulse = pulsing.has(tab.id)
          const active = tab.id === props.activeId
          return (
            <box
              key={tab.id}
              flexDirection="row"
              gap={0}
              flexShrink={0}
              paddingLeft={1}
              paddingRight={1}
              border={active ? ACTIVE_TAB_SIDES : true}
              borderStyle="rounded"
              borderColor={active ? theme.focusAccent : theme.borderActive}
              onMouseUp={(evt: { button: number; x: number; y: number }) => {
                if (evt.button === MouseButton.RIGHT && props.onContextMenu) props.onContextMenu(tab.id, evt.x, evt.y)
                else props.onSelect(tab.id)
              }}
            >
              {chipShown ? (
                <text fg={chip.fg} attributes={pulse ? TextAttributes.BOLD : undefined} wrapMode="none">
                  {`${chip.glyph} `}
                </text>
              ) : null}
              <text
                fg={active ? theme.text : pulse ? theme.success : theme.textMuted}
                attributes={pulse || active ? TextAttributes.BOLD : undefined}
                wrapMode="none"
              >
                {title}
              </text>
            </box>
          )
        })}
      </box>
    </box>
  )
}
