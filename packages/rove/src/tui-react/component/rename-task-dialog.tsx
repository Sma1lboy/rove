/** @jsxImportSource @opentui/react */

import { useState } from "react"
import { isBlankText, stripNewlines } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogField, DialogFooter, DialogHeader, DialogSection } from "../ui/dialog-parts"
import { INPUT_SCROLL } from "../ui/input-scroll"

export function RenameTaskDialogView(props: {
  currentTitle: string
  dialogTitle?: string
  fieldLabel?: string
  submitLabel?: string
  placeholder?: string
  allowEmpty?: boolean
  error?: string
  onType?: (value: string) => void
  onSubmit: (value: string) => void
  onCancel: () => void
}) {
  const dialog = useDialog()
  const t = useT()
  const { theme } = useTheme()
  const padX = useDialogPaddingX()
  const [value, setValue] = useState(props.currentTitle)

  function commit(): void {
    const v = value.trim()
    if (isBlankText(v) && !props.allowEmpty) return
    props.onSubmit(v)
    dialog.clear()
  }

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1}>
      <DialogHeader title={props.dialogTitle ?? t("common.rename.defaultTitle")} onClose={() => props.onCancel()} />
      <DialogSection label={props.fieldLabel ?? t("common.rename.defaultFieldLabel")} focused={true}>
        <DialogField focused={true}>
          <input
            {...INPUT_SCROLL}
            value={value}
            placeholder={props.placeholder ?? props.currentTitle}
            focused={true}
            onInput={(v: string) => {
              setValue(stripNewlines(v))
              props.onType?.(stripNewlines(v))
            }}
            onSubmit={() => commit()}
          />
        </DialogField>
      </DialogSection>
      {props.error ? (
        <text fg={theme.error} wrapMode="word">
          ※ {props.error}
        </text>
      ) : null}
      <DialogFooter>
        {t("common.rename.footerHint", { submitLabel: props.submitLabel ?? t("common.rename.defaultSubmitLabel") })}
      </DialogFooter>
    </box>
  )
}

function show(
  dialog: DialogContext,
  currentTitle: string,
  opts: {
    dialogTitle?: string
    fieldLabel?: string
    submitLabel?: string
    placeholder?: string
    allowEmpty?: boolean
    error?: string
    onType?: (value: string) => void
  } = {},
): Promise<string | undefined> {
  return showDialog<string>(dialog, (resolve) => (
    <RenameTaskDialogView
      currentTitle={currentTitle}
      dialogTitle={opts.dialogTitle}
      fieldLabel={opts.fieldLabel}
      submitLabel={opts.submitLabel}
      placeholder={opts.placeholder}
      allowEmpty={opts.allowEmpty}
      error={opts.error}
      onType={opts.onType}
      onSubmit={(v) => resolve(v)}
      onCancel={() => resolve(undefined)}
    />
  ))
}

export const RenameTaskDialog = {
  show,
}
