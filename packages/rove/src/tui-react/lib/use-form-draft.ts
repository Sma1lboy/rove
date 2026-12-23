import { patchForm, readForm } from "@sma1lboy/rove-core/lib/pure/form-draft.ts"
import { useState, useSyncExternalStore } from "react"
import { getDraft, loadDrafts, sentDraft, setDraft, subscribeDrafts } from "../../state/drafts"

export function useFormDraft<T extends object>(key: string, from: T) {
  useState(loadDrafts)
  const read = () => getDraft(key)
  const now = readForm(useSyncExternalStore(subscribeDrafts, read, read), from)
  const [opened] = useState(now)
  return {
    now,
    opened,
    patch: (next: Partial<T>) => setDraft(key, patchForm(getDraft(key), from, next)),
    clear: () => setDraft(key, ""),
    sent: () => sentDraft(key),
  }
}
