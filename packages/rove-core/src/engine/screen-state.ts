interface ScreenRule {
  readonly state: "working" | "blocked" | "idle"
  readonly bottomLines?: number
  readonly all?: readonly string[]
  readonly any?: readonly string[]
  readonly lineRegex?: readonly string[]
}

export interface EngineScreenManifest {
  readonly rules: readonly ScreenRule[]
}

const DEFAULT_BOTTOM_LINES = 12

function bottomRegion(captureText: string, lines: number): readonly string[] {
  const nonEmpty = captureText.split("\n").filter((l) => l.trim().length > 0)
  return nonEmpty.slice(-lines)
}

function ruleMatches(rule: ScreenRule, region: readonly string[]): boolean {
  const haystack = region.join("\n").toLowerCase()
  if (rule.all && !rule.all.every((s) => haystack.includes(s.toLowerCase()))) return false
  if (rule.any && !rule.any.some((s) => haystack.includes(s.toLowerCase()))) return false
  if (rule.lineRegex) {
    const regexes = rule.lineRegex.map((r) => new RegExp(r, "i"))
    if (!region.some((line) => regexes.some((re) => re.test(line)))) return false
  }
  return Boolean(rule.all || rule.any || rule.lineRegex)
}

export function classifyScreen(
  manifest: EngineScreenManifest,
  captureText: string,
): "working" | "blocked" | "idle" | null {
  for (const rule of manifest.rules) {
    const region = bottomRegion(captureText, rule.bottomLines ?? DEFAULT_BOTTOM_LINES)
    if (region.length === 0) continue
    if (ruleMatches(rule, region)) return rule.state
  }
  return null
}

const MAX_ERROR_ROWS = 6

export function screenErrorLine(
  errorLine: RegExp,
  rows: readonly string[],
  opts: { readonly last?: boolean } = {},
): string | undefined {
  const filled = rows.flatMap((row, index) => (row.trim() ? [index] : []))
  const window = filled.slice(-DEFAULT_BOTTOM_LINES)
  for (let k = window.length - 1; k >= 0; k--) {
    const start = window[k] as number
    if (!errorLine.test(rows[start] ?? "")) continue
    let end = start + 1
    while (end < rows.length && end - start < MAX_ERROR_ROWS && rows[end]?.trim()) end++
    if (opts.last && filled.some((index) => index >= end)) return undefined
    return rows
      .slice(start, end)
      .map((row) => row.trim())
      .join(" ")
  }
  return undefined
}
