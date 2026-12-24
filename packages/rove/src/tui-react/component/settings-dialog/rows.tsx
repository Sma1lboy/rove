/** @jsxImportSource @opentui/react */

import { type BoxRenderable, type RGBA, TextAttributes } from "@opentui/core"
import type { ReactNode } from "react"
import { useTheme } from "../../context/theme"

export function Row(props: {
  cursor: boolean
  rowRef: (r: BoxRenderable | null) => (() => void) | undefined
  onMouseUp: () => void
  fg: RGBA
  bold?: boolean
  idleBackground?: RGBA
  hint?: string
  children?: ReactNode
}) {
  const { theme } = useTheme()
  return (
    <box
      ref={props.rowRef}
      flexDirection="row"
      flexWrap="wrap"
      columnGap={1}
      paddingLeft={1}
      paddingRight={1}
      overflow="hidden"
      backgroundColor={props.cursor ? theme.primary : props.idleBackground}
      onMouseUp={props.onMouseUp}
    >
      <text
        fg={props.cursor ? theme.selectedListItemText : props.fg}
        attributes={props.bold ? TextAttributes.BOLD : undefined}
        wrapMode="word"
      >
        {props.children}
      </text>
      {props.hint ? (
        <text fg={props.cursor ? theme.selectedListItemText : theme.textMuted} wrapMode="word">
          {props.hint}
        </text>
      ) : null}
    </box>
  )
}

export function SubSection(props: { title: string; hint: string; paddingTop?: number; children?: ReactNode }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="column" gap={0} paddingTop={props.paddingTop ?? 1}>
      <text fg={theme.text} attributes={TextAttributes.BOLD}>
        {props.title}
      </text>
      <text fg={theme.textMuted} wrapMode="word">
        {props.hint}
      </text>
      {props.children}
    </box>
  )
}

export type SectionCursorProps = {
  level: "sidebar" | "body"
  bodyRow: number
  setLevel: (level: "sidebar" | "body") => void
  setBodyRow: (row: number) => void
  rowRef: (row: number) => (r: BoxRenderable | null) => (() => void) | undefined
}
