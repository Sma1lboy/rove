import type { ExpressionId } from "@meowsora/bloub"
import type { PlushCharacterId, PlushShapeId, PlushState } from "@meowsora/bloub/plush"
import { BODY_COLORS, CHARACTER_IDS, FACE_IDS, SHAPE_IDS } from "@sma1lboy/rove-core/bots/look.ts"
import type { BotLook, BotPose } from "./bots.ts"

export const PLUSH_STATE: Readonly<Record<BotPose, PlushState>> = {
  idle: "idle",
  working: "thinking",
  waiting: "wide",
  done: "notify",
  failed: "failed",
  asleep: "asleep",
}

export const HAIR_SHAPE: Readonly<Record<string, PlushShapeId>> = {
  short: "circle",
  long: "droplet",
  bob: "squircle",
  twin: "jellyfish",
  spiky: "triangle",
  pony: "capsule",
  curly: "cloud",
  bun: "pebble",
  straight: "ghost",
  side: "hexagon",
  space: "octopus",
  hawk: "diamond",
  pixie: "pentagon",
  helmet: "square",
}

export { BODY_COLORS, SHAPE_IDS }
export const DEALT_FACES: readonly ExpressionId[] = ["attentive", "surprised", "excited", "curious"]
const NARROW_FACES: readonly ExpressionId[] = ["attentive", "curious"]

export interface Plush {
  readonly character?: PlushCharacterId
  readonly shape: PlushShapeId
  readonly color: string
  readonly face?: ExpressionId
}

export interface PlushFit {
  readonly scale: number
  readonly y?: number
  readonly eyes?: number
}
export const POSE_EYES: Partial<Readonly<Record<BotPose, number>>> = { done: 0.78, waiting: 0.88 }
export const PLUSH_FIT: Readonly<Record<PlushShapeId, PlushFit>> = {
  circle: { scale: 1 },
  pebble: { scale: 1.08 },
  squircle: { scale: 1 },
  capsule: { scale: 1.1 },
  triangle: { scale: 1.06, y: 5 },
  hexagon: { scale: 1 },
  cloud: { scale: 1.11, y: -2 },
  droplet: { scale: 1.22, y: -1, eyes: 0.8 },
  square: { scale: 1 },
  diamond: { scale: 1 },
  pentagon: { scale: 1 },
  ghost: { scale: 1.14 },
  jellyfish: { scale: 1.12, y: 3 },
  octopus: { scale: 1.15, y: 3 },
}

export const botSeed = (repo: string): string =>
  repo
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() ?? ""

function hash(seed: string): number {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

const one = <T extends string>(all: readonly T[], value: unknown): T | undefined => all.find((id) => id === value)

const PHASES = 12
export const plushPhase = (repo: string): number => (hash(botSeed(repo)) % (PHASES * 100)) / 100

export function plushOf(repo: string, look?: BotLook): Plush {
  const h = hash(botSeed(repo))
  const hex = typeof look?.color === "string" && /^#[0-9a-f]{6}$/i.test(look.color) ? look.color.toLowerCase() : null
  const face = one(FACE_IDS, look?.face)
  const shape =
    one(SHAPE_IDS, look?.shape) ?? HAIR_SHAPE[look?.hair ?? ""] ?? (SHAPE_IDS[h % SHAPE_IDS.length] as PlushShapeId)
  const color = hex ?? (BODY_COLORS[(h >>> 8) % BODY_COLORS.length] as string)
  const character = one(CHARACTER_IDS, look?.character) ?? (look || botSeed(repo) !== "rove" ? undefined : "nexo")
  if (character) return { character, shape, color, face }
  const dealt = shape === "droplet" ? NARROW_FACES : DEALT_FACES
  return { shape, color, face: face ?? dealt[hash(shape + color) % dealt.length] }
}
