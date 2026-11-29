/**
 * Pure search matcher and ranker for Settings items, shared by the TUI and web clients.
 *
 * Every whitespace-separated token in the query must match at least one field of an item.
 * Short structured fields (label, section, group, keywords) support substring and compact-span
 * fuzzy matching; long prose descriptions (`hint`) use substring matching only so unrelated
 * sentences never produce false-positive subsequence hits.
 */

export interface SettingsSearchEntry<Section extends string = string> {
  /** Target setting anchor (web `data-setting-id` or TUI row id). */
  readonly id: string
  /** Section this setting belongs to. */
  readonly section: Section
  /** Localized section name shown on the result row. */
  readonly sectionLabel: string
  /** Optional localized subgroup heading. */
  readonly groupLabel?: string
  /** Primary setting name shown in the result list. */
  readonly label: string
  /** Optional localized description shown under the label. */
  readonly hint?: string
  /** Canonical terms and aliases (e.g. English keywords when viewing in zh). */
  readonly keywords?: readonly string[]
}

/**
 * Case-insensitive subsequence match bounded to a compact span so genuine abbreviations
 * (`wktr` → `Worktree`, `scbk` → `Scrollback`) match while scattered letters across long
 * labels (`sound` in `Transparent background`) do not.
 */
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

/** Lower score = better match for a single token against one entry; Infinity = no match. */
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

/**
 * Filter and rank Settings entries against `query`.
 * Empty or whitespace-only queries return `[]` so callers treat blank input as "not searching".
 */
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
