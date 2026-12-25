import { UNKNOWN, normalizeModel } from "@sma1lboy/rove-core/usage-stats/receipt.ts"

const CLAUDE_FAMILY = /^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d+))?(?:-\d{8})?(\[[^\]]+\])?$/i
const CLAUDE_ALIAS = /^(fable|opus|sonnet|haiku)(\[[^\]]+\])?$/i

export interface ClaudeModelInfo {
  readonly family: string
  readonly version: string | null
  readonly suffix: string
}

const titleWord = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1).toLowerCase()

export function parseClaudeModel(engineId: string, modelId: string): ClaudeModelInfo | null {
  if (engineId && engineId !== "claude") return null
  const norm = normalizeModel(engineId || UNKNOWN, modelId)
  if (norm === UNKNOWN) return null
  const full = CLAUDE_FAMILY.exec(norm)
  if (full) {
    const [, family = "", major = "", minor, suffix = ""] = full
    return {
      family: family.toLowerCase(),
      version: minor ? `${major}.${minor}` : major,
      suffix: suffix.toLowerCase(),
    }
  }
  const alias = CLAUDE_ALIAS.exec(norm)
  if (alias) {
    const [, family = "", suffix = ""] = alias
    return { family: family.toLowerCase(), version: null, suffix: suffix.toLowerCase() }
  }
  return null
}

export function canonicalModelKey(engineId: string, modelId: string): string {
  const norm = normalizeModel(engineId || UNKNOWN, modelId)
  if (norm === UNKNOWN) return ""
  const parsed = parseClaudeModel(engineId, norm)
  if (!parsed) return norm
  return parsed.version
    ? `claude-${parsed.family}-${parsed.version}${parsed.suffix}`
    : `${parsed.family}${parsed.suffix}`
}

export function modelsMatch(engineId: string, a: string, b: string): boolean {
  const ka = canonicalModelKey(engineId, a)
  const kb = canonicalModelKey(engineId, b)
  if (!ka || !kb) return false
  if (ka === kb) return true
  const pa = parseClaudeModel(engineId, a)
  const pb = parseClaudeModel(engineId, b)
  return Boolean(pa && pb && pa.family === pb.family && pa.suffix === pb.suffix && (!pa.version || !pb.version))
}

export function formatModelLabel(
  engineId: string,
  modelId: string,
  models: readonly { readonly id: string; readonly label?: string }[] = [],
): string {
  const raw = modelId.trim()
  if (!raw) return ""
  const norm = normalizeModel(engineId || UNKNOWN, raw)
  if (norm === UNKNOWN) return ""
  const hit = models.find((m) => (m.id === raw || m.id === norm) && m.label)
  if (hit?.label) return hit.label
  const full = CLAUDE_FAMILY.exec(norm)
  if (full) {
    const [, family = "", major = "", minor, suffix = ""] = full
    const version = minor ? `${major}.${minor}` : major
    return `${titleWord(family)} ${version}${suffix ? ` ${suffix}` : ""}`
  }
  const alias = CLAUDE_ALIAS.exec(norm)
  if (alias && (!engineId || engineId === "claude")) {
    const [, family = "", suffix = ""] = alias
    return `${titleWord(family)}${suffix ? ` ${suffix}` : ""}`
  }
  return norm
}
