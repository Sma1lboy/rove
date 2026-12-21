/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { approxCellWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { mixInk } from "../../tui/lib/breathe"
import {
  SIDEBAR_HOVER_TOOLTIP_MAX_WIDTH,
  SIDEBAR_HOVER_TOOLTIP_Z_INDEX,
  resolveSidebarHoverTooltipLayout,
} from "../../tui/panes/sidebar/hover-layout"
import { truncateTitle } from "../../tui/panes/sidebar/labels"
import { useTheme } from "../context/theme"
import { FRAME } from "./frame"

const CONTEXT_MENU_Z_INDEX = SIDEBAR_HOVER_TOOLTIP_Z_INDEX + 10

export interface ContextMenuEntry {
  readonly id: string
  readonly label: string
  readonly danger?: boolean
  readonly section?: string
  readonly cap?: string
}

function capCells(entry: ContextMenuEntry): number {
  return entry.cap ? approxCellWidth(entry.cap) + 1 : 0
}

const CAP_GAP = 2

function opensSection(entries: readonly ContextMenuEntry[], i: number): boolean {
  const entry = entries[i]
  return i > 0 && entry?.section !== undefined && entries[i - 1]?.section !== entry.section
}

export interface ContextSubmenu {
  readonly anchor: number
  readonly entries: readonly ContextMenuEntry[]
  readonly cursor: number
  readonly onPick: (id: string) => void
  readonly onHover?: (index: number) => void
}

type Layout = ReturnType<typeof resolveSidebarHoverTooltipLayout>

function menuLines(entries: readonly ContextMenuEntry[]): { text: string }[] {
  return [
    ...entries.map((entry) => ({ text: entry.label + " ".repeat(capCells(entry) + CAP_GAP) })),
    ...entries.flatMap((_, i) => (opensSection(entries, i) ? [{ text: "" }] : [])),
  ]
}

function MenuList(props: {
  readonly layout: Layout
  readonly entries: readonly ContextMenuEntry[]
  readonly cursor: number
  readonly lit?: number
  readonly onPick: (id: string) => void
  readonly onHover?: (index: number) => void
}) {
  const { surfaceTheme: theme } = useTheme()
  const { layout } = props
  const hoverFill =
    theme.text.intent === "rgb" && theme.backgroundMenu.intent === "rgb"
      ? mixInk(theme.text, theme.backgroundMenu, 0.14)
      : theme.backgroundElement
  return (
    <box
      position="absolute"
      zIndex={CONTEXT_MENU_Z_INDEX}
      left={layout.left}
      top={layout.top}
      width={layout.boxWidth}
      flexDirection="column"
      {...FRAME}
      borderColor={theme.border}
      backgroundColor={theme.backgroundMenu}
      paddingLeft={1}
      paddingRight={1}
      onMouseDown={(e: { stopPropagation(): void }) => e.stopPropagation()}
    >
      {props.entries.map((entry, i) => {
        const active = i === props.cursor || i === props.lit
        const fill = active ? (entry.danger ? theme.error : hoverFill) : undefined
        const ink = active && entry.danger ? theme.selectedListItemText : entry.danger ? theme.error : theme.text
        return [
          opensSection(props.entries, i) ? (
            <text key={`rule-${entry.id}`} fg={theme.border} wrapMode="none" flexShrink={0}>
              {"─".repeat(layout.innerWidth)}
            </text>
          ) : null,
          // biome-ignore lint/a11y/useKeyWithMouseEvents: a terminal box takes no focus; j/k move the same cursor
          <box
            key={entry.id}
            flexShrink={0}
            flexDirection="row"
            backgroundColor={fill}
            onMouseUp={() => props.onPick(entry.id)}
            onMouseOver={() => props.onHover?.(i)}
          >
            <text fg={ink} wrapMode="none" flexGrow={1}>
              {truncateTitle(entry.label, layout.innerWidth - capCells(entry))}
            </text>
            {entry.cap ? (
              <text
                fg={active && entry.danger ? theme.selectedListItemText : theme.textMuted}
                attributes={active ? undefined : TextAttributes.DIM}
                wrapMode="none"
                flexShrink={0}
              >
                {entry.cap}
              </text>
            ) : null}
          </box>,
        ]
      })}
    </box>
  )
}

export function ContextMenu(props: {
  readonly entries: readonly ContextMenuEntry[]
  readonly cursor: number
  readonly x: number
  readonly y: number
  readonly dims: { width: number; height: number }
  readonly onPick: (id: string) => void
  readonly onHover?: (index: number) => void
  readonly sub?: ContextSubmenu | null
}) {
  if (props.entries.length === 0) return null
  const screen = { screenWidth: props.dims.width, screenHeight: props.dims.height }
  const maxWidth = Math.min(SIDEBAR_HOVER_TOOLTIP_MAX_WIDTH, props.dims.width)
  const layout = resolveSidebarHoverTooltipLayout({
    hoverX: props.x,
    hoverY: props.y,
    ...screen,
    maxWidth,
    lines: menuLines(props.entries),
  })
  const sub = props.sub && props.sub.entries.length > 0 ? props.sub : null
  let subLayout: Layout | null = null
  if (sub) {
    const rules = props.entries.slice(0, sub.anchor + 1).filter((_, i) => opensSection(props.entries, i)).length
    const anchorRow = layout.top + 1 + sub.anchor + rules
    const right = layout.left + layout.boxWidth
    const beside = resolveSidebarHoverTooltipLayout({
      hoverX: right - 2,
      hoverY: anchorRow - 2,
      ...screen,
      maxWidth,
      lines: menuLines(sub.entries),
    })
    subLayout = beside.left >= right ? beside : { ...beside, left: Math.max(0, layout.left - beside.boxWidth) }
  }
  return (
    <>
      <MenuList
        layout={layout}
        entries={props.entries}
        cursor={props.cursor}
        lit={sub?.anchor}
        onPick={props.onPick}
        onHover={props.onHover}
      />
      {sub && subLayout ? (
        <MenuList
          layout={subLayout}
          entries={sub.entries}
          cursor={sub.cursor}
          onPick={sub.onPick}
          onHover={sub.onHover}
        />
      ) : null}
    </>
  )
}
