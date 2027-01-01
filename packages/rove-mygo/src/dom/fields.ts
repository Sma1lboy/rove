import { El } from "./element.ts"
import { Ev } from "./events.ts"
import { hooks } from "./hooks.ts"

export class Field extends El {
  val = ""
  a = 0
  z = 0
  dirty = false
  check = false
  files: any = null
  get type(): string {
    if (this.localName === "textarea") return "textarea"
    if (this.localName === "select") return this.at.has("multiple") ? "select-multiple" : "select-one"
    return this.at.get("type")?.toLowerCase() || "text"
  }
  set type(v: any) {
    this.setAttribute("type", v)
  }
  get value() {
    return this.dirty ? this.val : this.localName === "textarea" ? this.textContent : (this.at.get("value") ?? "")
  }
  set value(v: any) {
    const s = String(v ?? "")
    const was = this.value
    this.dirty = true
    if (s === was) {
      this.val = s
      return
    }
    this.val = s
    this.a = this.z = s.length
    hooks.value(this)
  }
  dv?: string
  get defaultValue() {
    return this.localName === "textarea" ? (this.dv ?? this.textContent) : (this.at.get("value") ?? "")
  }
  set defaultValue(v: any) {
    this.localName === "textarea"
      ? this.dv === undefined
        ? (this.textContent = this.dv = String(v))
        : (this.dv = String(v))
      : this.setAttribute("value", v)
  }
  get checked() {
    return this.check
  }
  set checked(v: any) {
    this.check = !!v
    hooks.attr(this, "checked")
  }
  get defaultChecked() {
    return this.at.has("checked")
  }
  set defaultChecked(v: any) {
    this.toggleAttribute("checked", !!v)
  }
  get selectionStart() {
    return this.a
  }
  set selectionStart(v: number) {
    this.setSelectionRange(v, this.z)
  }
  get selectionEnd() {
    return this.z
  }
  set selectionEnd(v: number) {
    this.setSelectionRange(this.a, v)
  }
  setSelectionRange(a: number, b: number) {
    const n = this.value.length
    a = Math.min(a, n)
    b = Math.min(b, n)
    if (a === this.a && b === this.z) return
    this.a = a
    this.z = b
    hooks.select(this)
  }
  select() {
    this.setSelectionRange(0, this.value.length)
  }
  get textLength() {
    return this.value.length
  }
  get form() {
    return this.closest("form")
  }
}

export class Dialog extends El {
  show() {
    this.open = true
  }
  showModal() {
    this.open = true
  }
  close() {
    this.open = false
    this.dispatchEvent(new Ev("close"))
  }
  open!: boolean
}

export class Form extends El {
  submit() {}
  requestSubmit() {
    this.dispatchEvent(new Ev("submit", { bubbles: true, cancelable: true }))
  }
  reset() {}
  get elements() {
    return this.querySelectorAll("input,textarea,select,button")
  }
}

export class Media extends El {
  play() {
    return Promise.resolve()
  }
  pause() {}
  load() {}
  paused = true
  currentTime = 0
  duration = 0
}

export class Img extends El {
  complete = true
  naturalWidth = 0
  naturalHeight = 0
  decode() {
    return Promise.resolve()
  }
}
