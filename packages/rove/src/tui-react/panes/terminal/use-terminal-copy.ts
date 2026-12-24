import { useRenderer } from "@opentui/react"
import { useEffect } from "react"
import { copyTextToSystemClipboard } from "../../../tui/lib/clipboard-copy"
import type { TaskPtyLike } from "../../../tui/panes/terminal/pty-types"
import { useOptionalNotifications } from "../../context/notifications"
import { useT } from "../../i18n"
import { useLatest } from "../../lib/use-latest"

export function useTerminalCopy(): (text: string) => void {
  const renderer = useRenderer()
  const notifications = useOptionalNotifications()
  const t = useT()
  return (text) => {
    void copyTextToSystemClipboard(text, (payload) => renderer?.copyToClipboardOSC52(payload)).then((copied) => {
      if (!copied) notifications?.notify({ kind: "error", taskId: "", tabId: "", title: t("tasks.toast.copyFailed") })
    })
  }
}

export function useEngineClipboard(pty: TaskPtyLike | null): void {
  const copyRef = useLatest(useTerminalCopy())
  useEffect(() => pty?.onClipboardWrite?.((text) => copyRef.current(text)), [pty])
}
