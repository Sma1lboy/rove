export interface SettingsSearchEntry<Section extends string = string> {
  readonly id: string
  readonly section: Section
  readonly sectionLabel: string
  readonly groupLabel?: string
  readonly label: string
  readonly hint?: string
  readonly keywords?: readonly string[]
}

function compactFuzzyMatch(token: string, haystack: string): boolean {
  const h = haystack.toLowerCase()
  const maxSpan = token.length * 2 + 2
  const firstChar = token.charCodeAt(0)
  for (let start = 0; start < h.length; start++) {
    if (h.charCodeAt(start) !== firstChar) continue
    const limit = Math.min(h.length, start + maxSpan)
    let ti = 1
    for (let hi = start + 1; hi < limit && ti < token.length; hi++) {
      if (h.charCodeAt(hi) === token.charCodeAt(ti)) ti++
    }
    if (ti === token.length) return true
  }
  return false
}

function scoreToken(token: string, entry: SettingsSearchEntry): number {
  const label = entry.label.toLowerCase()
  if (label === token) return 0
  if (label.startsWith(token)) return 1
  const idx = label.indexOf(token)
  if (idx >= 0) return idx === 0 || /[\s/_.:-]/.test(label[idx - 1] ?? "") ? 2 : 3

  const section = entry.sectionLabel.toLowerCase()
  const group = entry.groupLabel?.toLowerCase() ?? ""
  if (section.includes(token) || (group !== "" && group.includes(token))) return 4

  if (entry.keywords) {
    for (const kw of entry.keywords) {
      const k = kw.toLowerCase()
      if (k === token || k.startsWith(token)) return 4
      if (k.includes(token)) return 5
    }
  }

  const hint = entry.hint?.toLowerCase() ?? ""
  if (hint !== "" && hint.includes(token)) return 6

  if (token.length >= 2) {
    if (compactFuzzyMatch(token, label)) return 7
    if (compactFuzzyMatch(token, section) || (group !== "" && compactFuzzyMatch(token, group))) return 8
    if (entry.keywords?.some((kw) => compactFuzzyMatch(token, kw))) return 9
  }

  return Number.POSITIVE_INFINITY
}

export function filterSettingsEntries<Section extends string>(
  entries: readonly SettingsSearchEntry<Section>[],
  query: string,
): SettingsSearchEntry<Section>[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return []
  const tokens = trimmed.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  const ranked: { entry: SettingsSearchEntry<Section>; score: number; index: number }[] = []
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]
    if (!entry) continue
    let total = 0
    let matched = true
    for (const token of tokens) {
      const s = scoreToken(token, entry)
      if (!Number.isFinite(s)) {
        matched = false
        break
      }
      total += s
    }
    if (matched) ranked.push({ entry, score: total, index })
  }

  ranked.sort((a, b) => a.score - b.score || a.index - b.index)
  return ranked.map((r) => r.entry)
}
