import { t } from "../i18n/index.ts"
import { createStore } from "../store.ts"

export const DICTATE_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)

export const DEFAULT_DICTATE_CODE = DICTATE_MAC ? "MetaRight" : "AltRight"

const KEY = "rove.dictateKey"

function read(): string {
  try {
    return localStorage.getItem(KEY) || DEFAULT_DICTATE_CODE
  } catch {
    return DEFAULT_DICTATE_CODE
  }
}

export const dictateCode = createStore<string>(read())
export const recordingKey = createStore<boolean>(false)

export function setDictateCode(code: string): void {
  try {
    if (code === DEFAULT_DICTATE_CODE) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, code)
  } catch {}
  dictateCode.set(code)
}

const MODIFIERS = ["Meta", "Alt", "Control", "Shift"] as const
const MOD_NAME: Record<(typeof MODIFIERS)[number], string> = {
  Meta: DICTATE_MAC ? "⌘" : "Win",
  Alt: DICTATE_MAC ? "⌥" : "Alt",
  Control: "Ctrl",
  Shift: "Shift",
}

export function keyName(code: string): string {
  const side = /^(Meta|Alt|Control|Shift)(Left|Right)$/.exec(code)
  if (side) {
    const key = MOD_NAME[side[1] as (typeof MODIFIERS)[number]]
    return side[2] === "Right" ? t("voice.key.right", { key }) : t("voice.key.left", { key })
  }
  return code.replace(/^(Key|Digit)/, "")
}

export function otherModifierHeld(e: KeyboardEvent, code: string): boolean {
  const held = { Meta: e.metaKey, Alt: e.altKey, Control: e.ctrlKey, Shift: e.shiftKey }
  const altGr = code === "AltRight" && !DICTATE_MAC
  return MODIFIERS.some((mod) => held[mod] && !code.startsWith(mod) && !(altGr && mod === "Control"))
}
