import type { RoveBinding } from "./keybindings-table"

export function macDesktopChord(chord: string): string | null {
  if (chord === "ctrl+q") return null
  return chord.startsWith("ctrl+") && chord !== "ctrl+c" ? `cmd+${chord.slice("ctrl+".length)}` : chord
}

export const macDesktopChords = (chords: readonly string[]): string[] =>
  chords.flatMap((chord) => macDesktopChord(chord) ?? [])

export function applyMacDesktopKeymap(keymap: readonly RoveBinding[]): void {
  for (const row of keymap) {
    const mutable = row as { keys: readonly string[]; hint?: RoveBinding["hint"] }
    mutable.keys = row.id === "palette.open" ? ["cmd+k"] : macDesktopChords(row.keys)
    if (row.hint && !row.hint.keys.includes(" ")) {
      const hint = macDesktopChord(row.hint.keys)
      mutable.hint = hint ? { keys: hint } : undefined
    }
  }
}

export const macDesktopText = (text: string): string => text.replace(/\bctrl\b(?!\+[cqv]\b)/g, "cmd")
