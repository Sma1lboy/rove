import { document } from "../dom/document.ts"
import { Ev } from "../dom/events.ts"
import { Field } from "../dom/fields.ts"
import { host } from "../globals/host.ts"
import { addDefaultAction } from "../host/default-actions.ts"
import { onHostEvent } from "../host/events.ts"
import { FileList, handedFile } from "./attachments-file.ts"

const waiting = new Map<number, Field>()
let asked = 0

const isFileInput = (el: any) => el?.localName === "input" && el.at.get("type") === "file"

function open(input: any) {
  waiting.set(++asked, input)
  const request = { req: asked, multiple: input.at.has("multiple"), accept: input.at.get("accept") ?? "" }
  host("file-pick", JSON.stringify(request))
}

function labelled(label: any) {
  const id = label.at.get("for")
  return id ? (document as any).getElementById(id) : label.querySelector("input")
}

// Chromium: `value` of a file input names the first file, and setting it to ""
// drops them.
function fileValue() {
  const value = Object.getOwnPropertyDescriptor(Field.prototype, "value")!
  Object.defineProperty(Field.prototype, "value", {
    configurable: true,
    get(this: any) {
      if (!isFileInput(this)) return value.get!.call(this)
      return this.files?.[0] ? `C:\\fakepath\\${this.files[0].name}` : ""
    },
    set(this: any, v: any) {
      if (!isFileInput(this)) value.set!.call(this, v)
      else if (v === "" || v == null) this.files = new FileList()
    },
  })
}

export function install() {
  fileValue()
  onHostEvent("file-picked", (x) => {
    const input = waiting.get(x.req) as any
    waiting.delete(x.req)
    if (!input) return
    if (!x.files.length) return void input.dispatchEvent(new Ev("cancel", { bubbles: true }))
    input.files = FileList.holding(x.files.map(handedFile))
    for (const type of ["input", "change"]) input.dispatchEvent(new Ev(type, { bubbles: true }))
  })
  addDefaultAction("click", (target) => {
    if (isFileInput(target)) {
      open(target)
      return true
    }
    const label = target.closest("label")
    const control = label && labelled(label)
    if (!isFileInput(control)) return undefined
    control.click()
    return true
  })
}
