/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { useState } from "react"
import { useTheme } from "../context/theme"
import { useBindings } from "../lib/keymap"
import { type DialogContext, type DialogSize, showDialog, useDialog, useDialogPaddingX } from "./dialog"
import { DialogBody } from "./dialog-body"

export interface DialogChoiceOption<V> {
  readonly value: V | undefined
  readonly label: string
  readonly danger?: boolean
}

export function DialogChoice<V>(props: {
  title: string
  message: string
  options: readonly DialogChoiceOption<V>[]
  initial?: number
  onPick: (value: V | undefined) => void
}) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const padX = useDialogPaddingX()
  const [active, setActive] = useState(props.initial ?? 0)
  const count = props.options.length

  const commit = (index: number): void => {
    props.onPick(props.options[index]?.value)
    dialog.clear()
  }

  useBindings(() => ({
    bindings: [
      { key: "return", cmd: () => commit(active) },
      ...(["left", "h"] as const).map((key) => ({ key, cmd: () => setActive((a) => (a + count - 1) % count) })),
      ...(["right", "l"] as const).map((key) => ({ key, cmd: () => setActive((a) => (a + 1) % count) })),
    ],
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} paddingBottom={1} gap={0} flexShrink={1} overflow="hidden">
      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text attributes={TextAttributes.BOLD} fg={theme.text}>
          {props.title}
        </text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.clear()}>
          esc
        </text>
      </box>
      <DialogBody paddingTop={0}>
        <text fg={theme.textMuted}>{props.message}</text>
      </DialogBody>
      <box flexDirection="row" justifyContent="flex-end" flexShrink={0}>
        {props.options.map((option, i) => (
          <box
            key={option.label}
            paddingLeft={1}
            paddingRight={1}
            backgroundColor={i === active ? (option.danger ? theme.error : theme.primary) : undefined}
            onMouseUp={() => commit(i)}
          >
            <text fg={i === active ? theme.selectedListItemText : option.danger ? theme.error : theme.textMuted}>
              {option.label.charAt(0).toUpperCase() + option.label.slice(1)}
            </text>
          </box>
        ))}
      </box>
    </box>
  )
}

DialogChoice.show = <V,>(
  dialog: DialogContext,
  args: {
    title: string
    message: string
    options: readonly DialogChoiceOption<V>[]
    initial?: number
    size?: DialogSize
  },
): Promise<V | undefined> =>
  showDialog<V>(
    dialog,
    (resolve) => (
      <DialogChoice
        title={args.title}
        message={args.message}
        options={args.options}
        initial={args.initial}
        onPick={(value) => resolve(value as V)}
      />
    ),
    { size: args.size ?? "medium" },
  )
