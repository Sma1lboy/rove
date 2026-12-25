import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useFormDraft } from "../../lib/use-form-draft"

export interface HandoffDraft {
  vendor: VendorId
  prompt: string
  pins?: EnginePick
}

export function useHandoffDraft(source: string) {
  const { now, patch, clear } = useFormDraft<{ handoff?: HandoffDraft }>(`handoff/${source}`, {})
  const save = (handoff: HandoffDraft | undefined) => (handoff ? patch({ handoff }) : clear())
  return { draft: now.handoff, save }
}
