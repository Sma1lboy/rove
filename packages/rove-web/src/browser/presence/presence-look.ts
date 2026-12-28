import { locale, t } from "../../i18n/index.ts"
import type { DesktopBrowserBridge } from "../desktop-browser.ts"

const VARS = {
  "--paper": "--paper",
  "--popover": "--popover",
  "--inset": "--inset",
  "--menu": "--menu",
  "--line": "--line",
  "--ink": "--ink",
  "--muted": "--muted",
  "--accent": "--accent",
  "--error": "--error",
  "--warning": "--warning",
  "--sans": "--sans",
  "--mono": "--mono",
} as const

const LABELS = [
  "nav",
  "click",
  "clickOn",
  "type",
  "typeIn",
  "press",
  "scroll",
  "read",
  "upload",
  "choose",
  "chooseIn",
  "working",
  "control",
  "toggle",
  "toggleIn",
  "failed",
  "missing",
  "missingIt",
  "disabled",
  "slow",
  "stuck",
  "ask",
  "take",
  "back",
  "dismiss",
  "all",
] as const

export function presenceLook(root: HTMLElement = document.documentElement) {
  const style = getComputedStyle(root)
  const vars: Record<string, string> = {}
  for (const [name, from] of Object.entries(VARS)) {
    const value = style.getPropertyValue(from).trim()
    if (value) vars[name] = value
  }
  const labels: Record<string, string> = {}
  for (const name of LABELS) labels[name] = t(`browser.presence.${name}`)
  return { vars, labels }
}

let watchers = 0
let stop: (() => void) | null = null

export function watchPresenceLook(bridge: DesktopBrowserBridge): () => void {
  if (!bridge.setPresenceLook) return () => {}
  if (watchers++ === 0) {
    let sent = ""
    let frame = 0
    const send = () => {
      frame = 0
      const look = presenceLook()
      const said = JSON.stringify(look)
      if (said === sent) return
      sent = said
      void bridge.setPresenceLook?.(look).catch(() => {})
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(send)
    }
    const seen = new MutationObserver(soon)
    seen.observe(document.documentElement, { attributes: true })
    seen.observe(document.head, { childList: true })
    for (const sheet of document.head.querySelectorAll("style"))
      seen.observe(sheet, { childList: true, characterData: true, subtree: true })
    const offLocale = locale.subscribe(soon)
    send()
    stop = () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
      offLocale()
    }
  }
  return () => {
    if (--watchers === 0) {
      stop?.()
      stop = null
    }
  }
}
