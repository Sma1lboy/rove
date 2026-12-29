import * as Base from "@sma1lboy/rove-ui/dialog.tsx"
import type { ComponentProps } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { closeDialog } from "../../ui.ts"

type Own<P> = Omit<P, "onClose" | "closeLabel" | "closeButton" | "cancelLabel" | "unsaved">

export const unsavedWords = () => ({
  title: t("unsaved.title"),
  body: t("unsaved.body"),
  discard: t("unsaved.discard"),
  keep: t("unsaved.keep"),
})

function useChrome(onClose: () => void = closeDialog) {
  useLocale()
  return {
    onClose,
    closeLabel: t("dialog.close"),
    cancelLabel: t("dialog.cancel"),
    unsaved: unsavedWords(),
  }
}

export function DialogShell({
  keeps,
  ...props
}: Own<ComponentProps<typeof Base.DialogShell>> & { onClose?: () => void; keeps?: boolean }) {
  const { cancelLabel: _, unsaved, ...chrome } = useChrome(props.onClose)
  return <Base.DialogShell {...props} {...chrome} unsaved={keeps ? undefined : unsaved} />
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

export const DialogActions = (props: {
  busy: boolean
  disabled?: boolean
  submitLabel: string
  onCancel?: () => void
}) => <Base.DialogActions onCancel={closeDialog} {...props} cancelLabel={t("dialog.cancel")} />

export const useSubmit = () => Base.useSubmit(closeDialog)
