import type { PasteEvent } from "@opentui/core"
import { usePaste } from "@opentui/react"
import { stripHiddenChars } from "@sma1lboy/rove-core/lib/pure/display/hidden-chars.ts"
import { useOptionalNotifications } from "../context/notifications"
import { useT } from "../i18n"

type PasteLike = Pick<PasteEvent, "bytes" | "preventDefault">

export function usePromptPaste(active: boolean, onText?: (text: string, event: PasteLike) => void): void {
  const notif = useOptionalNotifications()
  const t = useT()
  usePaste((event: PasteLike) => {
    if (!active) return
    const { text, removed } = stripHiddenChars(new TextDecoder().decode(event.bytes))
    if (removed > 0) {
      event.bytes = new TextEncoder().encode(text)
      notif?.notify({
        kind: "needs_input",
        taskId: "",
        tabId: "",
        silent: true,
        key: "hidden-chars-removed",
        title: t("common.hiddenCharsRemoved", { count: removed }),
      })
    }
    onText?.(text, event)
  })
}
