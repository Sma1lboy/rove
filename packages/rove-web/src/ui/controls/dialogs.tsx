import * as Base from "@sma1lboy/rove-ui/dialog.tsx"
import { type ComponentProps, useEffect, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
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

export function TextDialog(props: Own<ComponentProps<typeof Base.TextDialog>>) {
  const [key] = useState(() => `dialog/${props.title}/${props.initial ?? ""}`)
  const [kept] = useState(() => getDraft(key))
  useEffect(() => () => setDraft(key, ""), [key])
  return <Base.TextDialog {...props} {...useChrome()} kept={kept} onType={(value) => setDraft(key, value)} />
}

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
