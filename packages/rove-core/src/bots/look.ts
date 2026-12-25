const HAIRS = [
  "short",
  "long",
  "bob",
  "twin",
  "spiky",
  "pony",
  "curly",
  "bun",
  "straight",
  "side",
  "space",
  "hawk",
  "pixie",
] as const
const ACCS = [
  "glasses",
  "headphones",
  "cap",
  "bow",
  "cat",
  "crown",
  "scarf",
  "star",
  "sunglasses",
  "mask",
  "beret",
  "beanie",
  "bunny",
  "flower",
  "halo",
  "bowtie",
  "bear",
  "sprout",
  "pins",
  "party",
  "cherries",
  "drops",
] as const
export const SHAPE_IDS = [
  "circle",
  "pebble",
  "squircle",
  "capsule",
  "triangle",
  "hexagon",
  "cloud",
  "droplet",
  "square",
  "diamond",
  "pentagon",
  "ghost",
  "jellyfish",
  "octopus",
] as const
export const BODY_COLORS: readonly string[] = [
  "#8b5e3c",
  "#e8483f",
  "#f08a24",
  "#f0b429",
  "#3ecf8e",
  "#2fbfa0",
  "#3b93f0",
  "#8b5cf6",
  "#e152b0",
]
export const FACE_IDS = [
  "neutral",
  "attentive",
  "surprised",
  "excited",
  "happy",
  "laughing",
  "angry",
  "sad",
  "scared",
  "wary",
  "confused",
  "curious",
  "proud",
  "shy",
  "unimpressed",
  "sleepy",
] as const
export const CHARACTER_IDS = ["nexo", "vita", "cloe", "malu", "yoshi", "fred"] as const

export interface BotLook {
  readonly shape?: string
  readonly color?: string
  readonly face?: string
  readonly character?: string
  readonly hair?: string
  readonly acc?: readonly string[]
}

interface LookPart {
  readonly values: readonly string[]
  readonly note?: string
  readonly many?: true
  readonly anyColor?: true
  readonly dealt?: true
  readonly retired?: true
}

const PARTS: Readonly<Record<keyof BotLook, LookPart>> = {
  shape: { values: SHAPE_IDS, dealt: true, note: "the plush body" },
  color: { values: BODY_COLORS, anyColor: true, dealt: true },
  face: { values: FACE_IDS, note: "the expression it wears at rest" },
  character: {
    values: CHARACTER_IDS,
    note: "a ready-made one with its own shape and color; use it alone or with face",
  },
  hair: { values: [...HAIRS, "helmet"], retired: true },
  acc: { values: ACCS, many: true, retired: true },
}
const OFFERED = Object.entries(PARTS).filter(([, part]) => !part.retired)

export const LOOK_PARTS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  OFFERED.map(([key, part]) => [key, part.anyColor ? [...part.values, "#rrggbb"] : part.values]),
)

export const LOOK_EXAMPLE = '{"shape":"cloud","color":"#8b5cf6","face":"curious"}'

export const LOOK_GUIDE = OFFERED.map(
  ([key, part]) =>
    `\`${key}\`: ${part.values.join(", ")}${part.anyColor ? ", or any #rrggbb" : ""}${part.note ? ` (${part.note})` : ""}`,
).join("; ")

const PART = /^[a-z0-9-]{1,24}$/
const COLOR = /^#[0-9a-f]{6}$/i
const NAMED = ["shape", "face", "character", "hair"] as const

export function botLook(value: unknown): BotLook {
  if (!value || typeof value !== "object") throw new Error(`a look is JSON like ${LOOK_EXAMPLE}`)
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

export function newLook(value: unknown): BotLook {
  for (const [key, given] of Object.entries(value && typeof value === "object" ? value : {})) {
    const part = Object.hasOwn(PARTS, key) ? PARTS[key as keyof BotLook] : undefined
    if (!part) throw new Error(`no part "${key}"; ${LOOK_GUIDE}`)
    if (given === undefined) continue
    const options = (LOOK_PARTS[key] ?? part.values).join(", ")
    if (part.many && !Array.isArray(given)) throw new Error(`${key} is a list of: ${options}`)
    for (const one of part.many ? (given as unknown[]) : [given]) {
      const known = typeof one === "string" && (part.values.includes(one) || (part.anyColor && COLOR.test(one)))
      if (!known) throw new Error(`no ${key} ${JSON.stringify(one)}; pick from: ${options}`)
    }
  }
  return botLook(value)
}

export function freeLook(worn: readonly (BotLook | undefined)[]): BotLook {
  const wearers = (key: keyof BotLook, value: string): number => worn.filter((look) => look?.[key] === value).length
  return Object.fromEntries(
    (Object.keys(PARTS) as (keyof BotLook)[])
      .filter((key) => PARTS[key].dealt)
      .map((key) => [
        key,
        PARTS[key].values.reduce((best, value) => (wearers(key, value) < wearers(key, best) ? value : best)),
      ]),
  )
}
