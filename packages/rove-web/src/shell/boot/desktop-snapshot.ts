import { useEffect } from "react"
import type { DesktopSnapshotBridge, SnapshotCapture } from "../../browser/desktop-browser.ts"
import { t } from "../../i18n/index.ts"
import { putAttachment } from "../../kanban/kanban-attach.ts"
import type { AppModel } from "../../model.ts"
import { termFor } from "../../terminal/term-control.ts"
import { activeStream, toast } from "../../ui.ts"

const bridge = (): DesktopSnapshotBridge | null =>
  typeof window !== "undefined" ? (window.roveDesktop?.snapshot ?? null) : null

async function attach(model: AppModel, capture: SnapshotCapture): Promise<void> {
  const files = [new File([new Uint8Array(capture.png)], capture.imageName, { type: "image/png" })]
  if (capture.notes) files.push(new File([capture.notes.markdown], capture.notes.name, { type: "text/markdown" }))
  const stream = activeStream.get()
  const control = stream ? termFor(stream) : undefined
  if (!stream || !control) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": new Blob([new Uint8Array(capture.png)], { type: "image/png" }),
        ...(capture.notes ? { "text/plain": new Blob([capture.notes.markdown], { type: "text/plain" }) } : {}),
      }),
    ])
    toast(t("snapshot.copied", { app: capture.app }))
    return
  }
  const task = stream.split("::")[0]
  for (const file of files) control.paste(`${await putAttachment(model.client, file, task)} `)
  control.focus()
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
