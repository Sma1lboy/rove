/** @jsxImportSource @opentui/react */

import { type BoxRenderable, TextAttributes } from "@opentui/core"
import type { ReactNode } from "react"
import type { PickerWindow } from "../../../tui/component/new-task-dialog/state"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useDialogFocus } from "../../ui/dialog-body"

export type PickerRow = {
  readonly key: string
  readonly body: string
  readonly accent?: boolean
  readonly dim?: string
}

export function PickerItem(props: { focused: boolean; children: ReactNode }) {
  const focus = useDialogFocus<BoxRenderable>(props.focused)
  return (
    <box {...focus} flexShrink={0}>
      {props.children}
    </box>
  )
}

export type PinnedPickerRow = PickerRow & { readonly index: number }

function PickerRowView(props: {
  row: PickerRow
  absoluteIndex: number
  isCursor: boolean
  focused: boolean
  onPick: (absoluteIndex: number) => void
}) {
  const { theme } = useTheme()
  const { row, absoluteIndex, isCursor, focused, onPick } = props
  const fg = isCursor ? theme.primary : row.accent ? theme.accent : theme.textMuted
  const attributes = isCursor ? TextAttributes.BOLD : undefined
  if (!row.dim) {
    return (
      <PickerItem focused={isCursor && focused}>
        <text fg={fg} attributes={attributes} wrapMode="none" onMouseUp={() => onPick(absoluteIndex)}>
          {isCursor ? "▸ " : "  "}
          {row.body}
        </text>
      </PickerItem>
    )
  }
  return (
    <PickerItem focused={isCursor && focused}>
      <box flexDirection="row" onMouseUp={() => onPick(absoluteIndex)}>
        <text fg={fg} attributes={attributes} wrapMode="none" flexShrink={0}>
          {isCursor ? "▸ " : "  "}
          {row.body}
        </text>
        <box flexGrow={1} />
        <text fg={theme.textMuted} wrapMode="none" truncate flexShrink={1}>
          {` ${row.dim}`}
        </text>
      </box>
    </PickerItem>
  )
}

export function PickerList(props: {
  window: PickerWindow
  cursor: number
  focused?: boolean
  indexOffset?: number
  pinnedTop?: readonly PinnedPickerRow[]
  rows: readonly PickerRow[]
  pinnedBottom?: readonly PinnedPickerRow[]
  onPick: (absoluteIndex: number) => void
  footer?: ReactNode
  paddingBottom?: number
}) {
  const { theme } = useTheme()
  const t = useT()
  const listFocused = props.focused !== false
  const focus = useDialogFocus<BoxRenderable>(listFocused)
  const offset = props.indexOffset ?? 0
  const below = props.window.total - props.window.start - props.window.items.length
  return (
    <box {...focus} gap={0} flexShrink={0} paddingLeft={2} paddingBottom={props.paddingBottom}>
      {props.pinnedTop?.map((row) => (
        <PickerRowView
          key={row.key}
          row={row}
          absoluteIndex={row.index}
          isCursor={row.index === props.cursor}
          focused={listFocused}
          onPick={props.onPick}
        />
      ))}
      {props.window.start > 0 ? (
        <text fg={theme.textMuted} wrapMode="none">
          {t("newTask.picker.moreAbove", { count: props.window.start })}
        </text>
      ) : null}
      {props.rows.map((row, i) => {
        const absoluteIndex = offset + props.window.start + i
        return (
          <PickerRowView
            key={row.key}
            row={row}
            absoluteIndex={absoluteIndex}
            isCursor={absoluteIndex === props.cursor}
            focused={listFocused}
            onPick={props.onPick}
          />
        )
      })}
      {below > 0 ? (
        <text fg={theme.textMuted} wrapMode="none">
          {t("newTask.picker.moreBelow", { count: below })}
        </text>
      ) : null}
      {props.pinnedBottom?.map((row) => (
        <PickerRowView
          key={row.key}
          row={row}
          absoluteIndex={row.index}
          isCursor={row.index === props.cursor}
          focused={listFocused}
          onPick={props.onPick}
        />
      ))}
      {props.footer}
    </box>
  )
}
