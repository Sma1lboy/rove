export interface BotLook {
  readonly hair?: string
  readonly color?: string
  readonly acc?: readonly string[]
  readonly shape?: string
  readonly face?: string
  readonly character?: string
}

const PART = /^[a-z0-9-]{1,24}$/
const COLOR = /^#[0-9a-f]{6}$/i
const NAMED = ["hair", "shape", "face", "character"] as const

export function botLook(value: unknown): BotLook {
  if (!value || typeof value !== "object")
    throw new Error("a look is { shape?, color?, face?, character?, hair?, acc? }")
  const given = value as Record<string, unknown>
  const { color, acc } = given
  const named: Partial<Record<(typeof NAMED)[number], string>> = {}
  for (const key of NAMED) {
    const part = given[key]
    if (part === undefined) continue
    if (typeof part !== "string" || !PART.test(part)) throw new Error(`bad ${key}`)
    named[key] = part
  }
  if (color !== undefined && (typeof color !== "string" || !COLOR.test(color))) throw new Error("bad color")
  if (
    acc !== undefined &&
    !(Array.isArray(acc) && acc.length <= 22 && acc.every((a) => typeof a === "string" && PART.test(a)))
  )
    throw new Error("bad acc")
  return { ...named, ...(color ? { color } : {}), ...(acc ? { acc: acc as string[] } : {}) }
}
