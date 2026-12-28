import { S, byId } from "../box/state.ts"
const G = globalThis as any

const whys: { t: number; who: Set<string> }[] = []

export function note() {
  const who = new Set<string>()
  for (const o of S.ops) {
    if (o[0] === "S" || o[0] === "x" || o[0] === "n") continue
    let e = byId.get(o[1])?.el,
      at = ""
    const own = e?.pseudo ? e.up : e
    for (let p = own; p && !at; p = p.parentElement)
      at = p.at?.get("data-tp-part") ?? p.at?.get("aria-label") ?? p.at?.get("data-row") ?? ""
    who.add(`${o[0]} ${own?.localName ?? "?"}.${(own?.at?.get("class") ?? "").slice(0, 50)} in ${at.slice(0, 30)}`)
  }
  const t = performance.now()
  whys.push({ t, who })
  while (whys[0]!.t < t - 10000) whys.shift()
}

G.__why = () => {
  const t = performance.now(),
    l = whys.filter((w) => w.t > t - 10000),
    n = new Map<string, number>()
  for (const w of l) for (const k of w.who) n.set(k, (n.get(k) ?? 0) + 1)
  return `${l.length} batches\n${[...n]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([k, v]) => `  ${v}× ${k}`)
    .join("\n")}`
}
