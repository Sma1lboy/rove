import type { RoveBinding } from "./keybindings-table"

export function macDesktopChord(chord: string): string | null {
  if (chord === "ctrl+q") return null
  return chord.startsWith("ctrl+") && chord !== "ctrl+c" ? `cmd+${chord.slice("ctrl+".length)}` : chord
}

export const macDesktopChords = (chords: readonly string[]): string[] =>
  chords.flatMap((chord) => macDesktopChord(chord) ?? [])

const MAC_ONLY: Readonly<Record<string, readonly string[]>> = {
  "palette.open": ["cmd+k"],
  "settings.open": ["cmd+,"],
  "files.quickOpen": ["cmd+p"],
  "files.searchText": ["cmd+shift+f"],
  "task.new.global": ["cmd+n"],
  "help.open": ["cmd+/", "f1"],
  "chat.tab.rename": ["cmd+shift+i", "f2"],
  "workspace.split.rename": ["cmd+shift+i", "f2"],
  "chat.tab.cycle-next": ["cmd+]", "ctrl+tab"],
  "chat.tab.cycle-prev": ["cmd+[", "ctrl+shift+tab"],
  "workspace.split.right": ["cmd+d", "cmd+\\"],
  "workspace.split.down": ["cmd+shift+d"],
  "workspace.split.focus-next": ["cmd+alt+down", "f3"],
  "focus.next": ["cmd+alt+right", "f4"],
  "focus.previous": ["cmd+alt+left"],
  "attention.next": ["cmd+j", "f7"],
  "terminal.reset": ["cmd+alt+r", "f5"],
  "sidebar.search.enter": ["/", "cmd+f"],
  "sidebar.delete": ["d", "cmd+backspace"],
}

export const macDesktopKeys = (id: string, chords: readonly string[]): readonly string[] =>
  MAC_ONLY[id] ?? macDesktopChords(chords)

export function applyMacDesktopKeymap(keymap: readonly RoveBinding[]): void {
  for (const row of keymap) {
    const mutable = row as { keys: readonly string[]; hint?: RoveBinding["hint"] }
    mutable.keys = macDesktopKeys(row.id, row.keys)
    if (row.hint && !row.hint.keys.includes(" ")) {
      const hint = MAC_ONLY[row.id]?.[0] ?? macDesktopChord(row.hint.keys)
      mutable.hint = hint ? { keys: hint } : undefined
    }
  }
}

export const macDesktopText = (text: string): string => text.replace(/\bctrl\b(?!\+[cqv]\b)/g, "cmd")

export const macDesktopStoredChord = (chord: string): string =>
  /^cmd\+(?![cq]$)/.test(chord) ? `ctrl+${chord.slice("cmd+".length)}` : chord

type DirectKeys = { readonly keys: readonly string[]; readonly hint?: { readonly keys: string } }

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export function macDesktopOverride<Row extends DirectKeys>(
  over: Row,
  shared?: DirectKeys,
  mac?: DirectKeys,
): Omit<Row, "keys" | "hint"> & DirectKeys {
  const keys = shared && mac && sameJson(over.keys, shared.keys) ? [...mac.keys] : macDesktopChords(over.keys)
  const untouched = shared && mac && sameJson(over.hint, shared.hint)
  const chord = !over.hint || over.hint.keys.includes(" ") ? over.hint?.keys : macDesktopChord(over.hint.keys)
  const hint = untouched ? mac.hint : chord ? { keys: chord } : undefined
  return { ...over, keys, hint }
}
