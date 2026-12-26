import type { KeyboardEvent } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { PART_BYTES, putAttachment } from "../../transcript/uploads/engine.ts"
import { toast } from "../../ui.ts"
import { appendQuote, draftKey } from "../composer/term-drafts.ts"
import { type Pane, fenceQuote, pasteToAgent } from "../composer/term-quote.ts"
import { isBrowserReservedKey, isCopyChord, macDeleteKey } from "../term-keys.ts"
import type { createCopyHold } from "../xterm/term-copy.ts"
import { type attachGhosttyInput, isModifierKey, translateKeyEvent } from "./desktop-ghostty-keys.ts"
import { type DesktopTerminalBridge, desktopTerminal } from "./desktop-terminal.ts"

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

export async function quoteGhosttySelection(args: {
  client: BridgeClient
  surfaceId: string
  pane: Pane
  atMenu: boolean
  refocus: () => void
}): Promise<void> {
  const bridge = desktopTerminal()
  if (!bridge) return
  const sel = await bridge.getSelection(args.surfaceId)
  const quote = fenceQuote(sel)
  if (quote === null) return
  const key = draftKey(args.pane.taskId, args.pane.tabId)
  const composer = document.querySelector<HTMLFormElement>(`[data-composer="${CSS.escape(key)}"]`)
  if (composer && composer.offsetParent !== null) {
    appendQuote(key, quote)
    await bridge.performAction(args.surfaceId, "clear_selection")
    const field = composer.querySelector("textarea")
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
    return
  }
  if (!(await pasteToAgent(args.client, args.pane, quote, args.atMenu))) return
  await bridge.performAction(args.surfaceId, "scroll_to_bottom")
  await bridge.performAction(args.surfaceId, "clear_selection")
  args.refocus()
}

export function handleGhosttyKeyDown(
  e: KeyboardEvent<HTMLTextAreaElement>,
  args: {
    client: BridgeClient
    taskId: string
    surfaceId: string
    bridge: DesktopTerminalBridge | null
    hold: ReturnType<typeof createCopyHold>
    typing: ReturnType<typeof attachGhosttyInput> | null
    selected: boolean
    copySelected: (fallback: string) => void
    refocus: () => void
  },
): void {
  const { client, taskId, surfaceId, bridge, hold, typing, selected, copySelected, refocus } = args
  hold.key()
  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "v") {
    e.preventDefault()
    pasteGhosttyClipboardImage(client, taskId, surfaceId, bridge, refocus)
    return
  }
  const chord = isCopyChord(e.nativeEvent)
  const held = chord === "copy" ? hold.text() : ""
  if (chord && (selected || held)) {
    e.preventDefault()
    copySelected(held)
    return
  }
  if (chord === "copy" && e.ctrlKey) {
    e.preventDefault()
    return
  }
  const del = macDeleteKey(e.nativeEvent)
  if (!del && isBrowserReservedKey(e.nativeEvent)) return
  if (typing?.composing() || e.nativeEvent.isComposing || e.keyCode === 229) return
  const translated = translateKeyEvent(
    {
      code: del?.code ?? e.code,
      key: del?.key ?? e.key,
      repeat: e.repeat,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey || !!del,
      altKey: e.altKey,
      metaKey: e.metaKey && !del,
      isComposing: false,
    },
    1,
  )
  if (!translated) return
  if (!isModifierKey(e.code)) {
    e.preventDefault()
    typing?.typed()
  }
  bridge?.sendKey(surfaceId, translated)
}

export function handleGhosttyKeyUp(
  e: KeyboardEvent<HTMLTextAreaElement>,
  args: {
    surfaceId: string
    bridge: DesktopTerminalBridge | null
    typing: ReturnType<typeof attachGhosttyInput> | null
  },
): void {
  const del = macDeleteKey(e.nativeEvent)
  if (
    (e.metaKey && !del) ||
    (!del && isBrowserReservedKey(e.nativeEvent)) ||
    args.typing?.composing() ||
    e.nativeEvent.isComposing ||
    e.keyCode === 229
  )
    return
  const translated = translateKeyEvent(
    {
      code: del?.code ?? e.code,
      key: del?.key ?? e.key,
      repeat: false,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey || !!del,
      altKey: e.altKey,
      metaKey: false,
      isComposing: false,
    },
    0,
  )
  if (translated) args.bridge?.sendKey(args.surfaceId, translated)
}
