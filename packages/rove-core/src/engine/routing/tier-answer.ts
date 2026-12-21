import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { AUTO_ROUTING_TIERS, type AutoRoutingTier, isAutoRoutingTier } from "./auto-routing.ts"

export const SUM_TOLERANCE = 0.02

export interface TierVerdict {
  readonly tier: AutoRoutingTier
  readonly confidence: number
  readonly probabilities?: Readonly<Record<AutoRoutingTier, number>>
}

export type Read<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: string }

const bad = (why: string): Read<never> => ({ ok: false, why })

function readConfidence(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined
}

export function readChoiceAnswer(answer: unknown): Read<TierVerdict> {
  if (!isObject(answer)) return bad("answer is not an object")
  const choice = answer.choice
  if (typeof choice !== "string" || !isAutoRoutingTier(choice)) {
    return bad(`choice ${JSON.stringify(choice)} is not one of the offered tiers`)
  }
  const probs = answer.probabilities
  if (!isObject(probs)) return bad("probabilities is not an object")
  const keys = Object.keys(probs).sort()
  const expected = [...AUTO_ROUTING_TIERS].sort()
  if (keys.length !== expected.length || keys.some((k, i) => k !== expected[i])) {
    return bad(`probabilities keys ${keys.join(",")} do not match the offered tiers`)
  }
  const values = {} as Record<AutoRoutingTier, number>
  let sum = 0
  for (const tier of AUTO_ROUTING_TIERS) {
    const p = probs[tier]
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) {
      return bad(`probability for ${tier} is not a number in [0,1]`)
    }
    values[tier] = p
    sum += p
  }
  if (Math.abs(sum - 1) > SUM_TOLERANCE) return bad(`probabilities sum to ${sum.toFixed(3)}`)
  for (const tier of AUTO_ROUTING_TIERS) {
    if (values[tier] > values[choice]) return bad(`choice ${choice} is not the most likely tier`)
  }
  const confidence = readConfidence(answer.confidence)
  if (confidence === undefined) return bad("confidence is missing or out of range")
  return { ok: true, value: { tier: choice, confidence, probabilities: values } }
}

export function readJevAnswer(payload: unknown): Read<TierVerdict> {
  if (!isObject(payload)) return bad("response is not an object")
  const answers = payload.answers
  if (!isObject(answers)) return bad("response has no answers")
  return readChoiceAnswer(answers.verdict)
}

export function readPlainAnswer(payload: unknown): Read<TierVerdict> {
  if (!isObject(payload)) return bad("response is not an object")
  const tier = payload.tier
  if (typeof tier !== "string" || !isAutoRoutingTier(tier)) {
    return bad(`tier ${JSON.stringify(tier)} is not one of ${AUTO_ROUTING_TIERS.join(", ")}`)
  }
  const confidence = readConfidence(payload.confidence)
  if (confidence === undefined) return bad("confidence is missing or not a number in [0,1]")
  return { ok: true, value: { tier, confidence } }
}
