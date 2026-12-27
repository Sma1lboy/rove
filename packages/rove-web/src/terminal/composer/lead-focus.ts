import { type RefObject, useEffect } from "react"
import {
  composerTakesFocus,
  focusAfterText,
  focusOwner,
  overlayOpen,
  selectingText,
  typingGoesToComposer,
} from "../../keys/esc-interrupt.ts"
import { isTouch } from "../../keys/key-hints.ts"
import type { AppModel } from "../../model.ts"

export function useLeadFocus(
  on: boolean,
  selection: AppModel["selection"] | undefined,
  taskId: string,
  field: RefObject<HTMLTextAreaElement | null>,
): void {
  useEffect(() => {
    if (!on) return
    const owner = () => focusOwner(document.activeElement instanceof HTMLElement ? document.activeElement : null)
    const focus = () => {
      if (field.current && document.activeElement !== field.current) focusAfterText(field.current)
    }
    const take = () => {
      if (composerTakesFocus(owner(), { overlay: overlayOpen(), touch: isTouch() })) focus()
    }
    if (!selectingText()) take()
    const offSelection = selection?.subscribe(() => {
      if (selection.get().taskId === taskId) take()
    })
    const onKey = (e: KeyboardEvent) => {
      if (typingGoesToComposer(e, owner(), overlayOpen())) focus()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      offSelection?.()
      window.removeEventListener("keydown", onKey)
    }
  }, [on, selection, taskId, field])
}
