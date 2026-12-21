import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useSyncExternalStore } from "react"

export interface HandoffDraft {
  vendor: VendorId
  prompt: string
}

const drafts = createStateCell(new Map<string, HandoffDraft>())

export function useHandoffDraft(source: string) {
  const read = () => drafts.get().get(source)
  const draft = useSyncExternalStore(drafts.subscribe, read, read)
  function save(value: HandoffDraft | undefined) {
    const next = new Map(drafts.get())
    next.delete(source)
    if (value) next.set(source, value)
    drafts.set(next)
  }
  return { draft, save }
}
