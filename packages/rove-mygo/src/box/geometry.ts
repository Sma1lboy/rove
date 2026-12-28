import { span } from "../debug/latency.ts"
import { S, byId, times } from "./state.ts"
const G = globalThis as any

export const geo = new Map<number, number[]>()

export const ZERO = [0, 0, 0, 0, 0, 0, 0, 0]

const hot = new Set<number>()

export function ask(ids: number[]) {
  if (S.ops.length) geo.clear()
  ids = ids.filter((i) => !geo.has(i))
  if (!ids.length) return
  for (const i of ids) {
    hot.delete(i)
    hot.add(i)
  }
  for (const i of hot)
    if (!byId.has(i)) hot.delete(i)
    else if (hot.size > 12) hot.delete(i)
    else if (!geo.has(i) && !ids.includes(i)) ids.push(i)
  const t = performance.now(),
    r = JSON.parse(G.__sync(`${ids.join()} ${JSON.stringify(S.ops)}`)) as number[][]
  S.ops = []
  S.okAt = 0
  ids.forEach((id, i) => geo.set(id, r[i]!))
  times.wait += performance.now() - t
  times.syncs++
  span(
    "sync",
    t,
    G.__who
      ? `${ids
          .slice(0, 3)
          .map((i) => {
            const e = byId.get(i)?.el
            return e?.at?.get("data-tp-part") ?? `${e?.localName}.${(e?.at?.get("class") ?? "").slice(0, 24)}`
          })
          .join(" ")} < ${new Error()
          .stack!.split("\n")
          .slice(1, 9)
          .map((x: string) => x.split("@")[0])
          .join("<")}`
      : "",
  )
}
