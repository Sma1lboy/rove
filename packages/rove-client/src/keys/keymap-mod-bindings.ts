import { normalizeChord } from "./keymap-overrides-parse"

export type ModKeyBinding = {
  readonly chord: string
  readonly kind: "pane" | "action"
  readonly target: string
}

export type ExtractedModKeybindings = {
  entries: ModKeyBinding[]
  warnings: string[]
}

const PLATFORM_SECTIONS: Readonly<Record<string, string[]>> = {
  darwin: ["darwin", "macos", "mac"],
  linux: ["linux"],
  win32: ["win32", "windows"],
}

const VALUE_RE = /^(pane|action):\s*([A-Za-z0-9][A-Za-z0-9._:-]*\.[A-Za-z0-9][A-Za-z0-9_:-]*)$/

function sectionOf(doc: unknown, key: string): Record<string, unknown> | null {
  if (typeof doc !== "object" || doc === null) return null
  const section = (doc as Record<string, unknown>)[key]
  if (typeof section !== "object" || section === null || Array.isArray(section)) return null
  return section as Record<string, unknown>
}

function collect(section: Record<string, unknown>, into: Map<string, ModKeyBinding>, warnings: string[]): void {
  for (const [rawChord, rawValue] of Object.entries(section)) {
    if (typeof rawValue !== "string") {
      warnings.push(`mods: ${rawChord}: value must be a "pane:<id>" or "action:<id>" string`)
      continue
    }
    const match = rawValue.trim().match(VALUE_RE)
    if (!match) {
      warnings.push(`mods: ${rawChord}: \`${rawValue}\` is not pane:<mod-id>.<local-id> or action:<...>`)
      continue
    }
    const chord = normalizeChord(rawChord)
    if ("error" in chord) {
      warnings.push(`mods: ${rawChord}: ${chord.error}`)
      continue
    }
    if (chord.warning) warnings.push(`mods: ${rawChord}: ${chord.warning}`)
    into.set(chord.chord, {
      chord: chord.chord,
      kind: match[1] as "pane" | "action",
      target: (match[2] as string).trim(),
    })
  }
}

export function extractModKeybindings(doc: unknown, platform: string): ExtractedModKeybindings {
  const warnings: string[] = []
  const byChord = new Map<string, ModKeyBinding>()
  const base = sectionOf(doc, "mods")
  if (base) collect(base, byChord, warnings)
  for (const alias of PLATFORM_SECTIONS[platform] ?? []) {
    const overlaySection = sectionOf(doc, alias)
    const overlay = overlaySection ? sectionOf(overlaySection, "mods") : null
    if (overlay) collect(overlay, byChord, warnings)
  }
  return { entries: [...byChord.values()], warnings }
}
