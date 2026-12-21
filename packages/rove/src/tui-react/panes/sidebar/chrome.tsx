/** @jsxImportSource @opentui/react */

import { MouseButton, TextAttributes } from "@opentui/core"
import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import { useState } from "react"
import type { SidebarNav } from "../../../tui/panes/sidebar/nav-core"
import { ShortcutRevealBadge } from "../../component/shortcut-reveal"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { usePageEntries } from "../../pages/registry"
import { useHoverFill } from "../../ui/use-hover-fill"

export const CHEVRON_FOLDED = "›"
export const CHEVRON_OPEN = "v"
const BRAND_CELLS = 8

export function SectionHeader(props: {
  label: string
  suffix?: string
  topPad?: boolean
  collapsed?: boolean
  onPress?: () => void
  onAdd?: () => void
  onContextMenu?: (x: number, y: number) => void
  depth?: number
  width?: number
}) {
  const { theme } = useTheme()
  const [hovered, setHovered] = useState(false)
  const chevron = props.collapsed === undefined ? null : props.collapsed ? CHEVRON_FOLDED : hovered ? CHEVRON_OPEN : " "
  const leftPad = 1 + (props.depth ?? 0) * 2
  const reserved =
    leftPad +
    1 +
    (chevron ? 2 : 0) +
    (props.suffix ? 1 + displayWidth(props.suffix) : 0) +
    (props.onAdd && hovered ? 2 : 0)
  const label =
    props.width !== undefined
      ? truncateEndCells(props.label, Math.max(4, props.width - reserved), charWidth)
      : props.label
  return (
    <box flexDirection="column" flexShrink={0}>
      {props.topPad ? (
        <box flexShrink={0}>
          <text wrapMode="none"> </text>
        </box>
      ) : null}
      {/* biome-ignore lint/a11y/useKeyWithMouseEvents: a terminal box takes no focus; the fold and New task have keys */}
      <box
        flexDirection="row"
        flexShrink={0}
        gap={1}
        paddingLeft={leftPad}
        paddingRight={1}
        onMouseOver={() => setHovered(true)}
        onMouseOut={() => setHovered(false)}
        onMouseUp={
          props.onPress || props.onContextMenu
            ? (evt: { button: number; x: number; y: number }) => {
                if (evt.button === MouseButton.RIGHT && props.onContextMenu) {
                  props.onContextMenu(evt.x, evt.y)
                  return
                }
                if (evt.button === MouseButton.LEFT) props.onPress?.()
              }
            : undefined
        }
      >
        <text fg={theme.textMuted} attributes={hovered ? undefined : TextAttributes.DIM} wrapMode="none" flexShrink={0}>
          {label}
        </text>
        {chevron ? (
          <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
            {chevron}
          </text>
        ) : null}
        <box flexGrow={1} />
        {props.suffix ? (
          <text fg={theme.info} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
            {props.suffix}
          </text>
        ) : null}
        {props.onAdd && hovered ? (
          <text
            fg={theme.text}
            wrapMode="none"
            flexShrink={0}
            onMouseUp={(evt: { button: number; stopPropagation(): void }) => {
              evt.stopPropagation()
              if (evt.button === MouseButton.LEFT) props.onAdd?.()
            }}
          >
            +
          </text>
        ) : null}
      </box>
    </box>
  )
}

export function SidebarSearchInput(props: {
  query: string
  matchCount: number
  totalCount: number
  placeholder?: string
  status?: string
  typing?: boolean
}) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <box flexDirection="row" gap={0} flexShrink={0} paddingBottom={1} paddingLeft={1}>
      <text fg={theme.info} wrapMode="none">
        /
      </text>
      <text fg={theme.text} wrapMode="none">
        {props.query}
      </text>
      {props.typing === false ? null : (
        <text fg={theme.info} attributes={TextAttributes.BLINK} wrapMode="none">
          █
        </text>
      )}
      {props.query.length === 0 ? (
        <text fg={theme.textMuted} wrapMode="none">
          {" "}
          {props.placeholder ?? t("tasks.search.placeholder")}
        </text>
      ) : (
        <text fg={theme.textMuted} wrapMode="none">
          {" "}
          {props.status ?? `${props.matchCount}/${props.totalCount}`}
        </text>
      )}
    </box>
  )
}

export function SidebarBrandHeader(props: {
  focused: boolean
  width?: number
  status: { label: string; emphasize: boolean } | null
  onStatusClick?: () => void
  update?: { label: string } | null
  onUpdateClick?: () => void
}) {
  const { theme } = useTheme()
  const contentWidth = props.width !== undefined ? Math.max(BRAND_CELLS, props.width - 2) : null
  const statusLabel = props.status
    ? contentWidth !== null
      ? truncateEndCells(props.status.label, Math.max(0, contentWidth - BRAND_CELLS - 1), charWidth)
      : props.status.label
    : null
  const statusCells = statusLabel ? displayWidth(statusLabel) : 0
  const updateCells = props.update ? displayWidth(props.update.label) : 0
  const inlineCells = BRAND_CELLS + (statusLabel ? 1 + statusCells : 0) + (props.update ? 1 + updateCells : 0)
  const updateInline = props.update != null && (contentWidth === null || inlineCells <= contentWidth)
  const updateLabel = props.update
    ? contentWidth !== null && !updateInline
      ? truncateEndCells(props.update.label, contentWidth, charWidth)
      : props.update.label
    : null
  const statusNode =
    props.status && statusLabel ? (
      <box position="relative" flexShrink={0} onMouseUp={() => props.onStatusClick?.()}>
        <text fg={props.status.emphasize ? theme.primary : theme.textMuted} wrapMode="none">
          {statusLabel}
        </text>
        {props.onStatusClick ? <ShortcutRevealBadge bindingId="inbox.show" /> : null}
      </box>
    ) : null
  const updateNode = updateLabel ? (
    <box position="relative" flexShrink={0} onMouseUp={() => props.onUpdateClick?.()}>
      <text fg={theme.warningOnHost} attributes={TextAttributes.BOLD} wrapMode="none">
        {updateLabel}
      </text>
      {props.onUpdateClick ? <ShortcutRevealBadge bindingId="tasks.update" /> : null}
    </box>
  ) : null
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1} marginBottom={1}>
      <box flexDirection="row" justifyContent="space-between" gap={1} flexShrink={0}>
        <text wrapMode="none" flexShrink={0}>
          <span fg={theme.primary}>[</span>
          <span fg={props.focused ? theme.text : theme.textMuted} attributes={TextAttributes.BOLD}>
            {" rove "}
          </span>
          <span fg={theme.primary}>]</span>
        </text>
        {statusNode || (updateNode && updateInline) ? (
          <box flexDirection="row" gap={1} flexShrink={0}>
            {statusNode}
            {updateInline ? updateNode : null}
          </box>
        ) : null}
      </box>
      {updateNode && !updateInline ? (
        <box flexDirection="row" justifyContent="flex-end" flexShrink={0}>
          {updateNode}
        </box>
      ) : null}
    </box>
  )
}

export function SidebarCreateAction(props: { onAddTask?: () => void }) {
  const { theme, transparentBackground } = useTheme()
  const t = useT()
  if (!props.onAddTask) return null

  return (
    <box
      position="relative"
      flexDirection="row"
      flexShrink={0}
      gap={1}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={transparentBackground ? undefined : theme.backgroundElement}
      onMouseUp={() => props.onAddTask?.()}
    >
      <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none" flexGrow={1}>
        {t("tasks.menu.newTask")}
      </text>
      <text fg={theme.primary} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
        +
      </text>
      <ShortcutRevealBadge bindingId="task.new" />
    </box>
  )
}

export function SidebarSettingsRow(props: { onOpenSettings: () => void }) {
  const { theme } = useTheme()
  const t = useT()
  const hover = useHoverFill()
  return (
    <box
      position="relative"
      flexShrink={0}
      backgroundColor={hover.fill}
      {...hover.handlers}
      onMouseUp={(e: { stopPropagation(): void }) => {
        e.stopPropagation()
        props.onOpenSettings()
      }}
    >
      <text fg={hover.hovered ? theme.text : theme.textMuted} wrapMode="none">
        {t("settings.title")}
      </text>
      <ShortcutRevealBadge bindingId="settings.open" />
    </box>
  )
}

export function SidebarNavRail(props: { nav: SidebarNav; setNav: (nav: SidebarNav) => void }) {
  useT()
  const pages = usePageEntries()
  if (pages.length === 0) return null
  return (
    <box flexDirection="column" flexShrink={0} paddingBottom={1}>
      {pages.map((item) => (
        <NavRow key={item.id} item={item} active={props.nav === item.id} onPick={() => props.setNav(item.id)} />
      ))}
    </box>
  )
}

function NavRow(props: { item: ReturnType<typeof usePageEntries>[number]; active: boolean; onPick: () => void }) {
  const { theme } = useTheme()
  const hover = useHoverFill()
  const { item, active } = props
  return (
    <box
      position="relative"
      flexDirection="row"
      flexShrink={0}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={hover.fill}
      {...hover.handlers}
      onMouseUp={(e: { stopPropagation(): void }) => {
        e.stopPropagation()
        props.onPick()
      }}
    >
      <text
        fg={active || hover.hovered ? theme.text : theme.textMuted}
        attributes={active ? TextAttributes.BOLD : undefined}
        wrapMode="none"
        flexGrow={1}
      >
        {item.title()}
      </text>
      {item.action ? <ShortcutRevealBadge bindingId={item.action} /> : null}
    </box>
  )
}
