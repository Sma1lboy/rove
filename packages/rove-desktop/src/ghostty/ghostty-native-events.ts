import { shell } from "electron"
import { isSafeExternalUrl } from "../browser/browser-protocol"
import { withoutHostAnswered } from "./ghostty-replies"
import type { NativeTerminalEvent } from "./ghostty-types"

export interface NativeEventSink {
  readonly isSurfaceLive: (id: string) => boolean
  readonly onInput: (id: string, text: string) => void
  readonly onSize: (id: string, cols: number, rows: number) => void
  readonly emit: (event: NativeTerminalEvent) => void
}

export function dispatchNativeGhosttyEvent(json: string, sink: NativeEventSink): void {
  let ev: Record<string, unknown>
  try {
    ev = JSON.parse(json) as Record<string, unknown>
  } catch {
    return
  }
  const id = typeof ev.id === "string" ? ev.id : null
  const action = typeof ev.action === "string" ? ev.action : null
  if (!id || !action) return
  if (action === "input" && typeof ev.dataBase64 === "string") {
    if (!sink.isSurfaceLive(id)) return
    const text = withoutHostAnswered(Buffer.from(ev.dataBase64, "base64").toString("utf8"))
    if (text.length > 0) sink.onInput(id, text)
    return
  }
  if (action === "size" && typeof ev.cols === "number" && typeof ev.rows === "number") {
    sink.onSize(id, ev.cols, ev.rows)
    return
  }
  if (action === "scrollbar") {
    sink.emit({
      id,
      action: "scrollbar",
      total: Number(ev.total ?? 0),
      offset: Number(ev.offset ?? 0),
      len: Number(ev.len ?? 0),
    })
    return
  }
  if (action === "selection") return void sink.emit({ id, action: "selection", selected: ev.selected === true })
  if (action === "cursor" && typeof ev.cursor === "string")
    return void sink.emit({ id, action: "cursor", cursor: ev.cursor })
  if (action === "openUrl" && typeof ev.url === "string") {
    if (isSafeExternalUrl(ev.url)) void shell.openExternal(ev.url)
    return
  }
  if (action === "clipboardWrite" && typeof ev.text === "string")
    return void sink.emit({ id, action: "clipboardWrite", text: ev.text })
  if (action === "bell") return void sink.emit({ id, action: "bell" })
  if (action === "title" && typeof ev.title === "string") sink.emit({ id, action: "title", title: ev.title })
}
