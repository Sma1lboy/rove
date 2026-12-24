import { useEffect } from "react"
import { deliverToSession } from "../../browser/browser-deliver.ts"
import type { DesktopSnapshotBridge, SnapshotCapture } from "../../browser/desktop-browser.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { termFor } from "../../terminal/term-control.ts"
import { activeStream, toast } from "../../ui.ts"

const bridge = (): DesktopSnapshotBridge | null =>
  typeof window !== "undefined" ? (window.roveDesktop?.snapshot ?? null) : null

async function attach(model: AppModel, capture: SnapshotCapture): Promise<void> {
  const files = [new File([new Uint8Array(capture.png)], capture.imageName, { type: "image/png" })]
  if (capture.notes) files.push(new File([capture.notes.markdown], capture.notes.name, { type: "text/markdown" }))
  const stream = activeStream.get()
  if (!stream || !termFor(stream)) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": new Blob([new Uint8Array(capture.png)], { type: "image/png" }),
        ...(capture.notes ? { "text/plain": new Blob([capture.notes.markdown], { type: "text/plain" }) } : {}),
      }),
    ])
    toast(t("snapshot.copied", { app: capture.app }))
    return
  }
  const [taskId = "", ...pane] = stream.split("::")
  await deliverToSession(model, taskId, { files, inline: true, tabId: pane.join("::") })
}

export function useDesktopSnapshot(model: AppModel): void {
  useEffect(() => {
    const snap = bridge()
    if (!snap) return
    const offCaptured = snap.onCaptured((capture) => {
      attach(model, capture).catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
    })
    const offFailed = snap.onFailed((reason) =>
      toast(t(reason === "screen" ? "snapshot.failedScreen" : "snapshot.failedCapture"), "error"),
    )
    return () => {
      offCaptured()
      offFailed()
    }
  }, [model])
}
