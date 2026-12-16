export interface KeyPress {
  readonly key: string
  readonly code?: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}

const NAMED: Readonly<Record<string, string>> = {
  Enter: "return",
  " ": "space",
  Escape: "escape",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  PageUp: "pageup",
  PageDown: "pagedown",
}

function nameOf(e: KeyPress): string {
  if (e.altKey && e.code) {
    const letter = /^Key([A-Z])$/.exec(e.code)
    if (letter?.[1]) return letter[1].toLowerCase()
    const digit = /^Digit(\d)$/.exec(e.code)
    if (digit?.[1]) return digit[1]
  }
  return NAMED[e.key] ?? e.key.toLowerCase()
}

export function chordCandidates(e: KeyPress): string[] {
  const name = nameOf(e)
  const base = name === "return" ? ["return", "enter"] : [name]
  const mods: string[] = []
  if (e.ctrlKey) mods.push("ctrl")
  if (e.metaKey) mods.push("cmd")
  if (e.altKey) mods.push("alt")
  const single = name.length === 1
  if (e.shiftKey && !single) mods.push("shift")
  if (mods.length === 0) return e.shiftKey && single ? [...base.map((n) => `shift+${n}`), ...base] : base
  if (e.shiftKey && single) return e.metaKey && /^[a-z]$/.test(name) ? [`${mods.join("+")}+shift+${name}`] : []
  return base.map((n) => `${mods.join("+")}+${n}`)
}

export function strokeText(chord: string): string {
  return chord.startsWith("shift+") && chord.length === "shift+".length + 1
    ? chord.slice("shift+".length).toUpperCase()
    : chord
}

export const storable = (candidates: readonly string[]): readonly string[] =>
  candidates.filter((chord) => !/\+shift\+.$/.test(chord))
