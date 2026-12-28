import { document } from "../dom/document.ts"
import { type HostEvent, elementOf, onHostEvent } from "../host/events.ts"
import { FileList, type NamedFile, handedFile } from "./attachments-file.ts"

const G = globalThis as any

class Transfer {
  dropEffect = "none"
  effectAllowed = "all"
  files = new FileList()
  private text = new Map<string, string>()
  private fileTypes: string[] = []
  private holdsFiles = false
  static of(files: NamedFile[], texts: Record<string, string> = {}, holdsFiles = files.length > 0) {
    const data = new Transfer()
    data.files = FileList.holding(files)
    data.fileTypes = files.map((f) => f.type)
    data.holdsFiles = holdsFiles
    for (const [k, v] of Object.entries(texts)) data.text.set(k, v)
    return data
  }
  get types() {
    return [...this.text.keys(), ...(this.holdsFiles ? ["Files"] : [])]
  }
  get items() {
    const strings = [...this.text].map(([type, value]) => ({
      kind: "string",
      type,
      getAsFile: () => null,
      getAsString: (take: (s: string) => void) => queueMicrotask(() => take(value)),
    }))
    const files = this.fileTypes.map((type, i) => ({
      kind: "file",
      type,
      getAsFile: () => this.files[i] ?? null,
      getAsString() {},
    }))
    return [...strings, ...files]
  }
  getData(format: string) {
    return this.text.get(format === "text" ? "text/plain" : format) ?? ""
  }
  setData(format: string, value: string) {
    this.text.set(format === "text" ? "text/plain" : format, String(value))
  }
  clearData() {
    this.text.clear()
  }
  setDragImage() {}
}

let over: any = null
let allowed = false

function drag(target: any, type: string, x: HostEvent, related: any, data: Transfer) {
  return target.dispatchEvent(
    new G.DragEvent(type, {
      bubbles: true,
      cancelable: type !== "dragleave",
      clientX: x.x,
      clientY: x.y,
      pageX: x.x,
      pageY: x.y,
      relatedTarget: related,
      dataTransfer: data,
      buttons: 1,
    }),
  )
}

const hovering = () => Transfer.of([], {}, true)

function enter(x: HostEvent) {
  const target = elementOf(x) ?? (document as any).body
  if (target === over) return
  const was = over?.isConnected ? over : null
  over = target
  allowed = false
  drag(target, "dragenter", x, was, hovering())
  if (was) drag(was, "dragleave", x, target, hovering())
}

function leave(x: HostEvent) {
  if (over?.isConnected) drag(over, "dragleave", x, null, hovering())
  over = null
}

function fileDrag(x: HostEvent) {
  if (x.k === "leave") return leave(x)
  if (x.k === "over") {
    enter(x)
    allowed = !drag(over, "dragover", x, null, hovering())
    return
  }
  enter(x)
  allowed ||= !drag(over, "dragover", x, null, hovering())
  if (!allowed) return leave(x)
  drag(over, "drop", x, null, Transfer.of(x.files.map(handedFile)))
  over = null
}

function insert(target: any, text: string) {
  const { value, selectionStart: a, selectionEnd: z } = target
  target.value = value.slice(0, a) + text + value.slice(z)
  target.setSelectionRange(a + text.length, a + text.length)
  target.dispatchEvent(new G.InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }))
}

function paste(x: HostEvent) {
  const target = (x.i && elementOf(x)) || (document as any).activeElement || (document as any).body
  const inside = (document as any).activeElement
  const at = inside && target.contains(inside) ? inside : target
  const texts: Record<string, string> = {}
  if (x.text) texts["text/plain"] = x.text
  if (x.html) texts["text/html"] = ""
  const data = Transfer.of(x.files.map(handedFile), texts)
  const event = new G.ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })
  if (at.dispatchEvent(event) && x.text && "selectionStart" in at) insert(at, x.text)
}

export function install() {
  G.DataTransfer = Transfer
  onHostEvent("file-drag", fileDrag)
  onHostEvent("file-paste", paste)
}
