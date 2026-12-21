import { type RowToken, isRowTokenTone } from "@sma1lboy/rove-daemon/daemon/tasks/row-tokens.ts"

export type { RowToken }

export type RowTokenMap = ReadonlyMap<string, readonly RowToken[]>

function parseToken(raw: unknown): RowToken | null {
  if (!raw || typeof raw !== "object") return null
  const t = raw as Record<string, unknown>
  if (typeof t.source !== "string" || typeof t.key !== "string") return null
  if (typeof t.text !== "string" || t.text.length === 0) return null
  if (typeof t.expiresAt !== "number" || !Number.isFinite(t.expiresAt)) return null
  return {
    source: t.source,
    key: t.key,
    text: t.text,
    ...(isRowTokenTone(t.tone) ? { tone: t.tone } : {}),
    expiresAt: t.expiresAt,
  }
}

export function parseRowTokensPayload(payload: unknown): RowTokenMap | null {
  const tokens = (payload as { tokens?: unknown } | undefined)?.tokens
  if (!tokens || typeof tokens !== "object" || Array.isArray(tokens)) return null
  const out = new Map<string, readonly RowToken[]>()
  for (const [taskId, list] of Object.entries(tokens as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    const parsed = list.map(parseToken).filter((token): token is RowToken => token !== null)
    if (parsed.length > 0) out.set(taskId, parsed)
  }
  return out
}

export function sameRowTokenMap(a: RowTokenMap, b: RowTokenMap): boolean {
  if (a.size !== b.size) return false
  for (const [taskId, left] of a) {
    const right = b.get(taskId)
    if (!right || right.length !== left.length) return false
    for (const [i, token] of left.entries()) {
      const other = right[i]
      if (
        !other ||
        other.source !== token.source ||
        other.key !== token.key ||
        other.text !== token.text ||
        other.tone !== token.tone ||
        other.expiresAt !== token.expiresAt
      )
        return false
    }
  }
  return true
}

export function liveRowTokens(map: RowTokenMap | undefined, taskId: string, now: number): readonly RowToken[] {
  const tokens = map?.get(taskId)
  if (!tokens || tokens.length === 0) return []
  return tokens.filter((token) => token.expiresAt > now)
}
