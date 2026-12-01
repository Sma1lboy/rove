/** @jsxImportSource @opentui/react */

import { useT } from "../i18n"
import { type DialogContext, type DialogSize, showDialog } from "./dialog"
import { DialogChoice, type DialogChoiceOption } from "./dialog-choice"

export type DialogConfirmProps = {
  title: string
  message: string
  onConfirm?: () => void
  onCancel?: () => void
  label?: string
  confirmLabel?: string
  danger?: boolean
  initialActive?: "confirm" | "cancel"
}

export type DialogConfirmResult = boolean | undefined
type DialogConfirmOptions = {
  danger?: boolean
  initialActive?: "confirm" | "cancel"
  size?: DialogSize
}

export function DialogConfirm(props: DialogConfirmProps) {
  const t = useT()
  const options: DialogChoiceOption<boolean>[] = [
    { value: false, label: props.label ?? t("common.cancel") },
    { value: true, label: props.confirmLabel ?? t("common.confirm"), danger: props.danger },
  ]
  const active = props.initialActive ?? (props.danger ? "cancel" : "confirm")
  return (
    <DialogChoice
      title={props.title}
      message={props.message}
      options={options}
      initial={active === "cancel" ? 0 : 1}
      onPick={(value) => (value ? props.onConfirm?.() : props.onCancel?.())}
    />
  )
}

DialogConfirm.show = (
  dialog: DialogContext,
  title: string,
  message: string,
  label?: string,
  confirmLabel?: string,
  options?: DialogConfirmOptions,
): Promise<DialogConfirmResult> => {
  return showDialog<boolean>(
    dialog,
    (resolve) => (
      <DialogConfirm
        title={title}
        message={message}
        onConfirm={() => resolve(true)}
        onCancel={() => resolve(false)}
        label={label}
        confirmLabel={confirmLabel}
        danger={options?.danger}
        initialActive={options?.initialActive}
      />
    ),
    { size: options?.size ?? "small" },
  )
}
