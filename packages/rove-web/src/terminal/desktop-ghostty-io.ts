import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { PART_BYTES, putAttachment } from "../kanban/kanban-attach.ts"
import { toast } from "../ui.ts"
import type { DesktopTerminalBridge } from "./desktop-terminal.ts"

export async function copyGhosttyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    toast(t("menu.copyFailed"), "error")
    return false
  }
}

export async function readClipboardFiles(): Promise<File[]> {
  if (!navigator.clipboard?.read) throw new Error(t("layout.pasteNeedsHttps"))
  const files: File[] = []
  for (const item of await navigator.clipboard.read()) {
    for (const type of item.types) {
      if (type.startsWith("image/") || type === "application/pdf") {
        files.push(new File([await item.getType(type)], "clipboard", { type }))
      }
    }
  }
  return files
}

export async function uploadAndPasteGhosttyFiles(
  client: BridgeClient,
  taskId: string,
  surfaceId: string,
  bridge: DesktopTerminalBridge | null,
  files: File[],
): Promise<void> {
  if (!bridge) return
  for (const file of files) {
    if (file.size > PART_BYTES) toast(t("layout.dropUploading", { name: file.name }))
    try {
      bridge.sendPaste(surfaceId, `${await putAttachment(client, file, taskId)} `)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    }
  }
}

export function handleGhosttyPaste(
  e: React.ClipboardEvent<HTMLElement>,
  client: BridgeClient,
  taskId: string,
  surfaceId: string,
  bridge: DesktopTerminalBridge | null,
  refocus: () => void,
): void {
  if ((e.target as Element).closest("form[data-composer]")) return
  const files = Array.from(e.clipboardData.files)
  if (files.length > 0) {
    e.preventDefault()
    e.stopPropagation()
    void uploadAndPasteGhosttyFiles(client, taskId, surfaceId, bridge, files).then(refocus)
    return
  }
  const text = e.clipboardData.getData("text/plain")
  if (text) {
    e.preventDefault()
    e.stopPropagation()
    bridge?.sendPaste(surfaceId, text)
    return
  }
  e.preventDefault()
  e.stopPropagation()
  pasteGhosttyClipboardImage(client, taskId, surfaceId, bridge, refocus)
}

export function pasteGhosttyClipboardImage(
  client: BridgeClient,
  taskId: string,
  surfaceId: string,
  bridge: DesktopTerminalBridge | null,
  refocus: () => void,
): void {
  void readClipboardFiles()
    .then((clipFiles) => {
      if (clipFiles.length === 0) toast(t("layout.pasteNoImage"), "error")
      else void uploadAndPasteGhosttyFiles(client, taskId, surfaceId, bridge, clipFiles).then(refocus)
    })
    .catch((err) =>
      toast(t("layout.pasteNoAccess", { error: err instanceof Error ? err.message : String(err) }), "error"),
    )
}
