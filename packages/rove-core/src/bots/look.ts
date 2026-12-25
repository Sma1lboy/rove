export const HAIRS = [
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
export const ACCS = [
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
export const HAIR_COLORS = [
  "#17474f",
  "#f58a4b",
  "#7a5ad6",
  "#f2c94c",
  "#5a3a30",
  "#3fa860",
  "#ec7aa5",
  "#2b2b30",
  "#e9e9ee",
]

export interface BotLook {
  readonly hair?: string
  readonly color?: string
  readonly acc?: readonly string[]
}

interface LookPart {
  readonly values: readonly string[]
  readonly note?: string
  readonly many?: true
  readonly anyColor?: true
}

const PARTS: Readonly<Record<keyof BotLook, LookPart>> = {
  hair: {
    values: [...HAIRS, "helmet"],
    note: "side is a side part, space double buns, hawk a mohawk, helmet a robot head",
  },
  color: { values: HAIR_COLORS, anyColor: true },
  acc: {
    values: ACCS,
    many: true,
    note: "cat, bunny and bear are ears, star is a hair clip, pins are barrettes, party is a party hat, drops are earrings",
  },
}

export const LOOK_PARTS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(PARTS).map(([key, part]) => [key, part.anyColor ? [...part.values, "#rrggbb"] : part.values]),
)

export const LOOK_EXAMPLE = '{"hair":"bob","color":"#7a5ad6","acc":["glasses"]}'

export const LOOK_GUIDE = Object.entries(PARTS)
  .map(
    ([key, part]) =>
      `\`${key}\`${part.many ? " (a list, any number)" : ""}: ${part.values.join(", ")}${part.anyColor ? ", or any #rrggbb" : ""}${part.note ? ` (${part.note})` : ""}`,
  )
  .join("; ")

const PART = /^[a-z0-9-]{1,24}$/
const COLOR = /^#[0-9a-f]{6}$/i

export function botLook(value: unknown): BotLook {
  if (!value || typeof value !== "object") throw new Error(`a look is JSON like ${LOOK_EXAMPLE}`)
  const { hair, color, acc } = value as Record<string, unknown>
  if (hair !== undefined && (typeof hair !== "string" || !PART.test(hair))) throw new Error("bad hair")
  if (color !== undefined && (typeof color !== "string" || !COLOR.test(color))) throw new Error("bad color")
  if (
    acc !== undefined &&
    !(Array.isArray(acc) && acc.length <= 22 && acc.every((a) => typeof a === "string" && PART.test(a)))
  )
    throw new Error("bad acc")
  return { ...(hair ? { hair } : {}), ...(color ? { color } : {}), ...(acc ? { acc: acc as string[] } : {}) }
}

export function newLook(value: unknown): BotLook {
  for (const [key, given] of Object.entries(value && typeof value === "object" ? value : {})) {
    const part = Object.hasOwn(PARTS, key) ? PARTS[key as keyof BotLook] : undefined
    if (!part) throw new Error(`no part "${key}"; ${LOOK_GUIDE}`)
    if (given === undefined) continue
    const options = LOOK_PARTS[key]?.join(", ")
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
      .filter((key) => !PARTS[key].many)
      .map((key) => [
        key,
        PARTS[key].values.reduce((best, value) => (wearers(key, value) < wearers(key, best) ? value : best)),
      ]),
  )
}
