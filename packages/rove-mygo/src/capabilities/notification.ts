import { onHostEvent } from "../host/events.ts"
import { host } from "../globals/host.ts"

const G = globalThis as any
const KEY = "rove-mygo.notification-permission"
const shown = new Map<string, any>()

class Notice {
  onclick: ((event: any) => void) | null = null
  tag: string
  static get permission() {
    return G.localStorage.getItem(KEY) ?? "default"
  }
  static async requestPermission() {
    if (Notice.permission === "default") G.localStorage.setItem(KEY, "granted")
    return Notice.permission
  }
  constructor(title: string, options: any = {}) {
    this.tag = String(options.tag ?? G.crypto.randomUUID())
    if (Notice.permission !== "granted") return
    shown.set(this.tag, this)
    host("notify", JSON.stringify({ id: this.tag, title, body: String(options.body ?? "") }))
  }
  close() {
    if (shown.get(this.tag) !== this) return
    shown.delete(this.tag)
    host("notify-close", this.tag)
  }
}

export function install() {
  G.Notification = Notice
  G.focus = () => host("window-focus", "")
  onHostEvent("notice-click", (x) => shown.get(x.id)?.onclick?.(new G.Event("click")))
  onHostEvent("notice-denied", () => G.localStorage.setItem(KEY, "denied"))
}
