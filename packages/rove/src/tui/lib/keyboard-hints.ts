import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import type { BindingReachability } from "@sma1lboy/rove-client/keys/keymap-reachability.ts"

export const KEY_HINTS_ENABLED_KEY = "hints.keyboard.enabled"

export function keyHintsEnabled(raw: unknown): boolean {
  return raw !== false
}

export type HintKvLike = {
  get: (key: string, fallback?: unknown) => unknown
  set: (key: string, value: unknown) => void
}

export function keyHintsToggleOn(kv: HintKvLike): boolean {
  return keyHintsEnabled(kv.get(KEY_HINTS_ENABLED_KEY, true))
}

export function toggleKeyHints(kv: HintKvLike): void {
  kv.set(KEY_HINTS_ENABLED_KEY, !keyHintsToggleOn(kv))
}

export type StatusHintToken = {
  chord: string
  msg: "commands" | "sidebar" | "help"
}

export function statusHintTokens(reach: BindingReachability, prefixKey: string | null): StatusHintToken[] {
  const tokens: StatusHintToken[] = []
  if (prefixKey !== null && reach.prefix.size > 0) {
    tokens.push({ chord: prefixKey, msg: "commands" })
  } else if (reach.inputPassthrough) {
    const cap = reach.direct.has("focus.sidebar") ? legendCap("focus.sidebar") : null
    if (cap) tokens.push({ chord: cap, msg: "sidebar" })
  }
  if (reach.direct.has("help.open")) {
    const cap = legendCap("help.open")
    if (cap) tokens.push({ chord: cap, msg: "help" })
  }
  return tokens
}

export type WizardKeyLine = {
  msg: "keysBare" | "keysOnePress" | "keysPrefix" | "keysHelp"
  params: Record<string, string>
}

export function wizardKeyLines(prefixKey: string | null): WizardKeyLine[] {
  const lines: WizardKeyLine[] = []
  const nav = legendCap("sidebar.nav")
  const open = legendCap("sidebar.select")
  if (nav && open) lines.push({ msg: "keysBare", params: { nav: formatChord(nav), open: formatChord(open) } })
  const newTab = legendCap("chat.tab.new")
  const focusNext = legendCap("focus.next")
  if (newTab && focusNext)
    lines.push({ msg: "keysOnePress", params: { newTab: formatChord(newTab), focusNext: formatChord(focusNext) } })
  if (prefixKey !== null) lines.push({ msg: "keysPrefix", params: { prefix: formatChord(prefixKey) } })
  const help = legendCap("help.open")
  if (help) lines.push({ msg: "keysHelp", params: { help: formatChord(help) } })
  return lines
}
