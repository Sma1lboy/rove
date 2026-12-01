import type { KeyEvent } from "./key-event"

export function matchKey(evt: KeyEvent): string[] {
  const base: string[] = []
  const name = evt.name
  if (name) base.push(name)
  if (name === "return") base.push("enter")
  if (name === "enter") base.push("return")

  if (name === "backspace" && evt.raw === "\b" && !evt.meta && !evt.option) base.push("ctrl+h")
  if (name === "linefeed" && !evt.meta && !evt.option) base.push("ctrl+j")

  const mods: string[] = []
  if (evt.ctrl) mods.push("ctrl")
  if (evt.meta || evt.super) mods.push("cmd")
  if (evt.option) mods.push("alt")
  const bareShiftChar = evt.shift && name !== undefined && name.length === 1 && mods.length === 0
  if (evt.shift && name && name.length > 1) mods.push("shift")

  if (mods.length === 0) {
    if (bareShiftChar) return [...base.map((n) => `shift+${n}`), ...base]
    return base
  }
  const prefix = `${mods.join("+")}+`
  const prefixed = base.map((n) => prefix + n)
  if (evt.shift && name !== undefined && name.length === 1 && evt.source === "kitty") {
    return [...base.map((n) => `${mods.join("+")}+shift+${n}`), ...prefixed]
  }
  return prefixed
}
