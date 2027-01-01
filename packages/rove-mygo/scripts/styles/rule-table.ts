import * as csstree from "css-tree"
import { parse } from "../../src/css/selector-parse.ts"
import { type Frames, keyframesOf } from "./animation-keyframes.ts"
import { expand } from "./expand.ts"

const SKIP =
  /^(-moz-|-webkit-(?!line-clamp|user-select|app-region)|syntax|font-display|unicode-range|src|will-change|touch-action|overscroll|scrollbar|text-autospace|text-spacing|corner-shape|animation-timeline|animation-range|transition-behavior|resize|field-sizing|appearance|isolation|contain$|color-scheme|font-variant-lig|interpolate)/
const ONLY_VARIABLES = /^--[^,]*(,\s*--[^,]*)*$/

export function ruleTable(css: string, src = "") {
  const ast = csstree.parse(css, { parseCustomProperty: false })
  const gen = csstree.generate
  const out: any = { rules: [], props: {}, sels: [], keyframes: {} }
  const layers: string[] = []
  const rules: { sel: string; decl: any[]; layer: number; media: string[]; order: number }[] = []
  const declarations = (block: any) => {
    const decl: any[] = []
    block.children.forEach((d: any) => {
      if (d.type !== "Declaration" || SKIP.test(d.property)) return
      const said = gen(d.value).trim()
      const v = d.property === "transition" && ONLY_VARIABLES.test(said) ? "none" : said
      for (const [p, x] of d.property.startsWith("--") ? [[d.property, v]] : expand(d.property, v))
        decl.push(d.important ? [p, x, 1] : [p, x])
    })
    return decl
  }
  const walk = (list: any, layer: number, media: string[]) =>
    list.forEach((n: any) => {
      if (n.type === "Rule") {
        const decl = declarations(n.block)
        if (decl.length) rules.push({ sel: gen(n.prelude), decl, layer, media, order: rules.length })
      } else if (n.type === "Atrule") {
        const pre = n.prelude ? gen(n.prelude) : ""
        if (n.name === "layer") {
          if (!n.block) {
            for (const x of pre.split(",")) if (!layers.includes(x.trim())) layers.push(x.trim())
            return
          }
          if (!layers.includes(pre)) layers.push(pre)
          if (pre !== "properties") walk(n.block.children, layers.indexOf(pre), media)
        } else if (n.name === "keyframes") out.keyframes[pre] = keyframesOf(n, gen)
        else if (n.name === "media") walk(n.block.children, layer, [...media, pre])
        else if (n.name === "supports") {
          if (!/^not|hyphens/.test(pre)) walk(n.block.children, layer, media)
        } else if (n.name === "property") {
          const x: any = {}
          n.block.children.forEach((d: any) => (x[d.property] = gen(d.value).trim()))
          out.props[pre] = [x.inherits === "true" ? 1 : 0, x["initial-value"] ?? null]
        } else if (n.name === "container") walk(n.block.children, layer, [...media, `@container ${pre}`])
      }
    })
  walk((ast as any).children, 1e3, [])
  const sels = new Map(
    rules.map((r) => [r, parse(r.sel).filter((s: any) => !s.e || /^(before|after|placeholder)$/.test(s.e))]),
  )
  for (const r of rules) if (!sels.get(r)!.length) r.decl = []

  const said = new Set<string>(),
    heads: string[] = []
  for (const m of src.matchAll(/(--[\w-]+)(\$\{)?/g)) m[2] ? m[1]!.length > 4 && heads.push(m[1]!) : said.add(m[1]!)
  const framed = (Object.values(out.keyframes).flat() as Frames).map(([, values]) => values)
  const gone = new Set<string>()
  for (let more = true; more; ) {
    more = false
    const used = new Set(said)
    for (const r of rules)
      for (const [, v] of r.decl) for (const m of String(v).matchAll(/var\((--[\w-]+)/g)) used.add(m[1]!)
    for (const v of framed.flatMap((values) => Object.values(values)))
      for (const m of v.matchAll(/var\((--[\w-]+)/g)) used.add(m[1]!)
    for (const r of rules) {
      const keep = r.decl.filter(
        ([p]) => !p.startsWith("--") || used.has(p) || heads.some((h) => p.startsWith(h)) || (gone.add(p), false),
      )
      if (keep.length < r.decl.length) {
        r.decl = keep
        more = true
      }
    }
  }
  for (const r of rules) {
    if (!r.decl.length) continue
    const id = out.rules.length
    out.rules.push(r.decl)
    for (const s of sels.get(r)!) {
      out.sels.push([s, id, r.media.length ? r.media : 0, r.layer, r.order])
    }
  }

  out.sels.sort((a: any, b: any) => a[3] - b[3] || a[0].w - b[0].w || a[4] - b[4])
  out.sels = out.sels.map((x: any) => (x[2] ? [x[0], x[1], x[2]] : [x[0], x[1]]))
  return out
}
