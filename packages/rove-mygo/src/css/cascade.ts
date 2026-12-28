import { colour } from "./colour.ts"
import { type Comp, INHERIT, type Inh, ROOT, type Vars, inherits } from "./computed.ts"
import { len } from "./length.ts"
import { byRank, props, rules } from "./sheet.ts"
import { stats } from "./stats.ts"
import { subst } from "./variables.ts"

function put(m: Map<string, string>, p: string, v: string) {
  if (p === "transition" || p === "animation") for (const k of m.keys()) if (k.startsWith(`${p}-`)) m.delete(k)
  m.set(p, v)
}

export function cascade(ranks: string, inline?: Map<string, string>): Map<string, string> {
  const m = new Map<string, string>()
  let imp: Map<string, string> | undefined
  for (const r of ranks.split(" "))
    if (r) for (const [p, v, i] of rules[byRank[+r]!.rule]!) put(i ? (imp ??= new Map()) : m, p, v)
  if (inline) for (const [p, v] of inline) if (p !== "opacity") for (const [a, b] of expandInline(p, v)) put(m, a, b)
  if (imp) for (const [p, v] of imp) put(m, p, v)
  return m
}

const SIDES = ["top", "right", "bottom", "left"]

const expandInline = (p: string, v: string): [string, string][] =>
  p === "padding" || p === "margin"
    ? SIDES.map((s) => [`${p}-${s}`, v])
    : p === "inset"
      ? SIDES.map((s) => [s, v])
      : p === "overflow"
        ? [
            ["overflow-x", v],
            ["overflow-y", v],
          ]
        : p === "gap"
          ? [
              ["row-gap", v.split(" ")[0]!],
              ["column-gap", v.split(" ")[1] ?? v],
            ]
          : p === "background"
            ? [["background-color", v]]
            : p === "grid-column" || p === "grid-row"
              ? [
                  [`${p}-start`, v.split("/")[0]!.trim()],
                  [`${p}-end`, v.split("/")[1]?.trim() ?? "auto"],
                ]
              : [[p, v]]

const comps = new Map<string, Map<number, Comp>>(),
  inhs = new Map<string, Inh>()

let cid = 0

const tied = new Set<string>()

export const clearComps = () => comps.clear()

export function compute(
  ranks: string,
  inline: Map<string, string> | undefined,
  parent: Comp | null,
  blockify: boolean,
): Comp {
  const up = parent?.inh ?? ROOT
  const own_ = inline?.size ? [...inline].filter((x) => x[0] !== "opacity").join(";") : ""
  let shelf = comps.get(ranks)
  if (!shelf) comps.set(ranks, (shelf = new Map()))
  const key = tied.has(ranks) ? -(parent?.id ?? 0) * 2 - +blockify - 1 : up.id * 2 + +blockify
  let c = own_ ? undefined : shelf.get(key)
  if (c) {
    stats.reused++
    return c
  }
  c = computeFresh(ranks, inline, parent, blockify, inhs)
  if (!own_) {
    if (!tied.has(ranks) && [...c.sp].some(([p, v]) => v === "inherit" && !inherits.has(p))) {
      tied.add(ranks)
      shelf.set(-(parent?.id ?? 0) * 2 - +blockify - 1, c)
    } else shelf.set(key, c)
  }
  stats.comps++
  return c
}

export function computeFresh(
  ranks: string,
  inline: Map<string, string> | undefined,
  parent: Comp | null,
  blockify: boolean,
  cache?: Map<string, Inh>,
): Comp {
  const up = parent?.inh ?? ROOT
  const [base, ...more] = ranks.split("|") as [string, ...string[]]
  const sp = cascade(base, inline),
    own = new Map<string, string>()
  const inhVars = new Map<string, string>()
  for (const [p, v] of sp)
    if (p.startsWith("--")) {
      own.set(p, v)
      if (!props[p] || props[p]![0]) inhVars.set(p, v)
    }
  const vars: Vars = inhVars.size ? { own: inhVars, up: up.vars } : up.vars
  const tmp = { own, inh: { vars } as Inh }
  let v = up.v,
    fs = up.fs,
    k = ""
  for (const p of INHERIT) {
    const raw = sp.get(p)
    if (raw === undefined) continue
    let x = raw === "inherit" || raw === "unset" ? up.v[p] : subst(raw, tmp)
    if (x === undefined || x === "") continue
    if (p === "font-size") {
      const l = len(x, up.fs, up.fs)
      if (!l) continue
      fs = l.p
      x = String(fs)
    } else if (p === "color") x = colour(x, up.v.color!) ?? up.v.color!
    else if (p === "font-weight") x = x === "bold" ? "700" : x === "normal" ? "400" : x
    else if ((p === "line-height" || p === "letter-spacing") && /[a-z%]/.test(x) && x !== "normal") {
      const l = len(x, fs, fs)
      x = l ? `${l.p}px` : "normal"
    }
    if (v[p] === x) continue
    if (v === up.v) v = { ...v }
    v[p] = x
    k += `${p}:${x};`
  }
  let inh = up
  if (k || inhVars.size) {
    const ik = `${up.id}#${k}#${inhVars.size ? [...inhVars].join(";") : ""}`
    const saved = cache?.get(ik)
    if (saved) inh = saved
    else {
      inh = { id: ++cid, v, fs, vars }
      cache?.set(ik, inh)
    }
  }
  const c: Comp = { id: ++cid, sp, own, inh, up, r: new Map(), states: [], display: "", parent }
  let d = get(c, "display") ?? "inline"
  if (blockify && d.startsWith("inline")) d = d === "inline" || d === "inline-block" ? "block" : d.slice(7)
  c.display = d
  for (const m of more) {
    const i = m.indexOf(":"),
      all = cascade(
        [...new Set([...base.split(" "), ...m.slice(i + 1).split(" ")])]
          .filter(Boolean)
          .sort((a, b) => +a - +b)
          .join(" "),
        inline,
      ),
      diff = new Map<string, string>()
    for (const [p, v] of all) if (sp.get(p) !== v) diff.set(p, v)
    if (diff.size) c.states.push([m.slice(0, i), diff])
  }

  return c
}

export function get(c: Comp, p: string): string | undefined {
  if (c.r.has(p)) return c.r.get(p)
  const raw = c.sp.get(p)
  let v: string | undefined
  if (inherits.has(p)) v = c.inh.v[p]
  else if (raw === "inherit") v = c.parent ? get(c.parent, p) : undefined
  else if (raw !== undefined && raw !== "initial" && raw !== "unset") v = subst(raw, c)
  c.r.set(p, v)
  return v
}

export function withState(c: Comp, diff: Map<string, string>): Comp {
  const own = new Map(c.own)
  for (const [p, v] of diff) if (p.startsWith("--")) own.set(p, v)
  return {
    ...c,
    sp: new Map([...c.sp, ...diff]),
    own,
    r: new Map(),
    states: [],
    inh: {
      ...c.inh,
      v: {
        ...c.inh.v,
        ...(diff.has("color") && {
          color: colour(subst(diff.get("color")!, { own, inh: c.inh }), c.up.v.color!) ?? c.inh.v.color!,
        }),
      },
    },
  }
}
