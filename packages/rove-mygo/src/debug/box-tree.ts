import { sids } from "../box/ops.ts"
import { byId } from "../box/state.ts"
import { document } from "../dom/document.ts"

const G = globalThis as any

G.__dump = () => {
  const names = [...sids.keys()]
  const out: string[] = []
  const walk = (id: number, d: number) => {
    const b = byId.get(id)
    if (!b) return
    const e = b.el
    out.push(
      `${" ".repeat(d)}${id} ${b.kind} ${e.localName ?? "::"}${e.at?.get("data-tp-part") ? `#${e.at.get("data-tp-part")}` : ""} ${names[(b.sid ?? 1) - 1]} ${/text|rich|svg/.test(b.kind) ? (b.data ?? "").slice(0, 120) : ""}`,
    )
    const l = /rich/.test(b.kind)
      ? JSON.parse(b.data!)
          .filter((x: any) => x.length === 1)
          .map((x: any) => x[0])
      : (b.kids ?? "").split(",").filter(Boolean).map(Number)
    for (const k of l) walk(k, d + 1)
  }
  walk((document.documentElement as any).bx.id, 0)
  return `\n${out.join("\n")}`
}
