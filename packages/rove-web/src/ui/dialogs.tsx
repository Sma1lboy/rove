import * as Base from "@sma1lboy/rove-ui/dialog.tsx"
import type { ComponentProps } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { closeDialog } from "../ui.ts"
import { DialogClose } from "./nav-button.tsx"

export { type Choice, errorText } from "@sma1lboy/rove-ui/dialog.tsx"

type Own<P> = Omit<P, "onClose" | "closeLabel" | "closeButton" | "cancelLabel">

function useChrome(onClose: () => void = closeDialog) {
  useLocale()
  return { onClose, closeButton: <DialogClose onClick={onClose} />, cancelLabel: t("dialog.cancel") }
}

export function DialogShell(props: Own<ComponentProps<typeof Base.DialogShell>> & { onClose?: () => void }) {
  const { cancelLabel: _, ...chrome } = useChrome(props.onClose)
  return <Base.DialogShell {...props} {...chrome} />
}

export const TextDialog = (props: Own<ComponentProps<typeof Base.TextDialog>>) => (
  <Base.TextDialog {...props} {...useChrome()} />
)

export const ConfirmDialog = (props: Own<ComponentProps<typeof Base.ConfirmDialog>>) => (
  <Base.ConfirmDialog {...props} {...useChrome()} />
)

export function ChoiceDialog(props: Own<ComponentProps<typeof Base.ChoiceDialog>>) {
  const { cancelLabel: _, ...chrome } = useChrome()
  return <Base.ChoiceDialog {...props} {...chrome} />
}

export const DialogActions = (props: { busy: boolean; submitLabel: string }) => (
  <Base.DialogActions {...props} cancelLabel={t("dialog.cancel")} onCancel={closeDialog} />
)

export const useSubmit = () => Base.useSubmit(closeDialog)
