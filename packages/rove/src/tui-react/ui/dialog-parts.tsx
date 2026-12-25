/** @jsxImportSource @opentui/react */

import type { BoxRenderable, RGBA } from "@opentui/core"
import { TextAttributes } from "@opentui/core"
import type { ReactNode } from "react"
import { useTheme } from "../context/theme"
import { useTerminalSize } from "../lib/use-terminal-size"
import { useDialogFocus } from "./dialog-body"
import { FRAME } from "./frame"

const FRAMED_DIALOG_MIN_ROWS = 34

function useDialogCompact(): boolean {
  return useTerminalSize().height < FRAMED_DIALOG_MIN_ROWS
}

function useFieldFill(): RGBA | "transparent" {
  const { theme, transparentBackground } = useTheme()
  return transparentBackground ? "transparent" : theme.backgroundElement
}

export function DialogHeader(props: { title?: string; children?: ReactNode; onClose: () => void }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
      {props.children ?? (
        <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
          {props.title}
        </text>
      )}
      <text fg={theme.textMuted} wrapMode="none" onMouseUp={props.onClose}>
        esc
      </text>
    </box>
  )
}

export function DialogLabel(props: { label: string; focused: boolean; hint?: string; onPress?: () => void }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="row" gap={2}>
      <text
        fg={props.focused ? theme.primary : theme.textMuted}
        attributes={props.focused ? TextAttributes.BOLD | TextAttributes.UNDERLINE : TextAttributes.BOLD}
        wrapMode="none"
        flexShrink={0}
        onMouseUp={props.onPress}
      >
        {props.label}
      </text>
      {props.hint ? (
        <text fg={theme.textMuted} wrapMode="none" truncate flexShrink={1}>
          {props.hint}
        </text>
      ) : null}
    </box>
  )
}

export function DialogField(props: { focused: boolean; children?: ReactNode; paddingBottom?: number }) {
  const { theme } = useTheme()
  const fill = useFieldFill()
  if (useDialogCompact()) {
    return (
      <box paddingLeft={2} paddingBottom={props.paddingBottom} flexShrink={0}>
        {props.children}
      </box>
    )
  }
  return (
    <box
      {...FRAME}
      flexShrink={0}
      borderColor={props.focused ? theme.primary : theme.borderSubtle}
      backgroundColor={fill}
      paddingLeft={1}
      paddingRight={1}
      {...(props.paddingBottom === undefined ? {} : { paddingBottom: props.paddingBottom })}
    >
      {props.children}
    </box>
  )
}

export function DialogSection(props: {
  label: string
  focused: boolean
  hint?: string
  onPress?: () => void
  children?: ReactNode
  paddingBottom?: number
}) {
  const focus = useDialogFocus<BoxRenderable>(props.focused)
  return (
    <box {...focus} gap={0} paddingBottom={props.paddingBottom} flexShrink={0}>
      <DialogLabel label={props.label} focused={props.focused} hint={props.hint} onPress={props.onPress} />
      {props.children}
    </box>
  )
}

export function ChipButton(props: {
  label: string
  selected: boolean
  onPress: () => void
  tone?: "muted" | "text"
  paddingBottom?: number
}) {
  const { theme } = useTheme()
  const label = (
    <text
      fg={props.selected ? theme.primary : props.tone === "text" ? theme.text : theme.textMuted}
      attributes={props.selected ? TextAttributes.BOLD : undefined}
      wrapMode="none"
      flexShrink={1}
      truncate
    >
      {props.label}
    </text>
  )
  if (useDialogCompact()) {
    return (
      <box flexDirection="row" flexShrink={0} maxWidth="100%" onMouseUp={props.onPress}>
        <text fg={props.selected ? theme.primary : theme.textMuted} wrapMode="none">
          {props.selected ? "▸ " : "  "}
        </text>
        {label}
      </box>
    )
  }
  return (
    <box
      {...FRAME}
      flexShrink={0}
      maxWidth="100%"
      borderColor={props.selected ? theme.primary : theme.borderSubtle}
      paddingLeft={2}
      paddingRight={2}
      {...(props.paddingBottom === undefined ? {} : { paddingBottom: props.paddingBottom })}
      onMouseUp={props.onPress}
    >
      {label}
    </box>
  )
}

export function ChipRow<T extends string>(props: {
  choices: readonly T[]
  selected: T
  onPick: (choice: T) => void
  display?: (choice: T) => string
  paddingBottom?: number
}) {
  return (
    <box flexDirection="row" flexWrap="wrap" alignItems="flex-start" columnGap={1} rowGap={0} flexShrink={0}>
      {props.choices.map((choice) => (
        <ChipButton
          key={choice}
          label={props.display ? props.display(choice) : choice}
          selected={choice === props.selected}
          onPress={() => props.onPick(choice)}
          {...(props.paddingBottom === undefined ? {} : { paddingBottom: props.paddingBottom })}
        />
      ))}
    </box>
  )
}

export function DialogFooter(props: { children?: ReactNode; paddingBottom?: number }) {
  const { theme } = useTheme()
  return (
    <box paddingBottom={props.paddingBottom ?? 1} flexShrink={0}>
      <text fg={theme.textMuted} wrapMode="word">
        {props.children}
      </text>
    </box>
  )
}

export function DialogActions(props: {
  label: string
  focused: boolean
  onPress: () => void
  paddingTop?: number
  paddingBottom?: number
}) {
  const { theme } = useTheme()
  return (
    <box
      flexDirection="row"
      justifyContent="flex-end"
      alignItems="center"
      paddingTop={props.paddingTop ?? 1}
      paddingBottom={props.paddingBottom ?? 1}
      flexShrink={0}
    >
      <text
        fg={props.focused ? theme.primary : theme.text}
        attributes={props.focused ? TextAttributes.BOLD : undefined}
        wrapMode="none"
        onMouseUp={props.onPress}
      >
        {`${props.focused ? "▸ " : ""}[ ${props.label} ]`}
      </text>
    </box>
  )
}
