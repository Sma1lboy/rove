import { patchForm, readForm } from "@sma1lboy/rove-core/lib/pure/form-draft.ts"
import { useMemo, useSyncExternalStore } from "react"
import { t } from "../../i18n/index.ts"
import { closeDialog, dialog, toast } from "../../ui.ts"
import { getDraft, setDraft, subscribeDrafts } from "./term-drafts.ts"

export const patchDraft = <T extends object>(key: string, from: T, next: Partial<T>): void =>
  setDraft(key, patchForm(getDraft(key), from, next))

export function useFormDraft<T extends object>(key: string, from: T) {
  const read = () => getDraft(key)
  const kept = useSyncExternalStore(subscribeDrafts, read, read)
  const typed = useMemo(() => readForm<object>(kept, {}), [kept])
  return {
    now: { ...from, ...typed } as T,
    touched: kept !== "",
    patch: (next: Partial<T>) => patchDraft(key, from, next),
    clear: () => setDraft(key, ""),
  }
}

export function dropDraft(key: string, reopen?: () => void): void {
  const text = getDraft(key)
  if (text === "") return
  setDraft(key, "")
  toast(t("unsaved.dropped"), "info", {
    of: text,
    label: t("unsaved.restore"),
    run: () => {
      if (getDraft(key) === "") setDraft(key, text)
      reopen?.()
    },
  })
}

export function cancelForm(key: string, close: () => void = closeDialog): void {
  const form = dialog.get()
  close()
  dropDraft(key, () => {
    if (dialog.get() === null) dialog.set(form)
  })
}
