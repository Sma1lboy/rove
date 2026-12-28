import { get } from "./cascade.ts"
import { args } from "./colour.ts"
import type { Comp } from "./computed.ts"
import { len } from "./length.ts"

export type TransitionStyle = [properties: string, durations: string, easings: string, delays: string]
const SOURCES = ["transition", "transition-property"]
const TIME = /^-?[\d.]+m?s$/
const EASING = /^(linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end)$|^(cubic-bezier|steps|linear)\(/
const words = (v: string) => v.match(/(?:[\w-]*\([^()]*(?:\([^()]*\)[^()]*)*\)|[^\s]+)/g) ?? []

function ms(v: string | undefined): number {
  if (!v) return 0
  const plain = v.replace(/([\d.]+)ms\b/g, "$1").replace(/([\d.]+)s\b/g, (_, seconds) => String(+seconds * 1000))
  return Number.isNaN(+plain) ? (len(plain, 16)?.p ?? 0) : +plain
}

export const hasTransition = (c: Comp) => SOURCES.some((p) => (c.sp.get(p) ?? "none") !== "none")

const list = (c: Comp, p: string, initial: string) => args(get(c, p) ?? initial)
const nth = <T>(l: T[], i: number) => l[i % l.length]!

export function transitionsOf(c: Comp): TransitionStyle | undefined {
  const short = args(get(c, "transition") ?? "").map((one) => {
    const parts = words(one)
    const times = parts.filter((w) => TIME.test(w))
    const easing = parts.find((w) => EASING.test(w)) ?? "ease"
    const property = parts.find((w) => !TIME.test(w) && !EASING.test(w)) ?? "all"
    return { property, time: times[0] ?? "0s", delay: times[1] ?? "0s", easing }
  })
  const initial = (k: keyof (typeof short)[number]) => short.map((x) => x[k]).join(", ")
  const times = list(c, "transition-duration", initial("time")).map(ms)
  const delays = list(c, "transition-delay", initial("delay")).map(ms)
  const easings = list(c, "transition-timing-function", initial("easing"))
  const all = list(c, "transition-property", initial("property"))
    .map((property, i) => ({ property, time: nth(times, i), easing: nth(easings, i), delay: nth(delays, i) }))
    .filter((t) => t.property !== "none" && !t.property.startsWith("--") && t.time + t.delay > 0)
  if (!all.length) return undefined
  return [
    all.map((t) => t.property).join(", "),
    all.map((t) => `${t.time}ms`).join(", "),
    all.map((t) => t.easing).join(", "),
    all.map((t) => `${t.delay}ms`).join(", "),
  ]
}
