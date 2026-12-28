import { type Inh, type Vars } from "./computed.ts"
import { keyframes, props, rules } from "./sheet.ts"

const referenced = new Set<string>()
const omitted = new Set<string>()
let scanned = 0

export function isReferenced(name: string) {
  if (referenced.has(name)) return true
  omitted.add(name)
  return false
}

export function reference(name: string) {
  if (referenced.has(name)) return false
  referenced.add(name)
  return omitted.delete(name)
}

export function scanVariables(declarations: Iterable<[string, string, 1?]>) {
  let changed = false
  for (const [, value] of declarations) {
    if (!value.includes("var(")) continue
    for (const [, name] of value.matchAll(/\bvar\(\s*(--[^\s,)]+)/g)) if (reference(name!)) changed = true
  }
  return changed
}

export function scanRules() {
  let changed = false
  while (scanned < rules.length) if (scanVariables(rules[scanned++]!)) changed = true
  return changed
}

scanRules()
for (const frames of Object.values(keyframes)) for (const [, frame] of frames) scanVariables(Object.entries(frame))

function lookup(n: string, c: { own: Map<string, string>; inh: Inh }): string | undefined {
  const p = props[n]
  if (p && !p[0]) return c.own.get(n) ?? p[1] ?? undefined
  for (let v: Vars | null = c.inh.vars; v; v = v.up) {
    const x = v.own.get(n)
    if (x !== undefined) return x
  }
  return p?.[1] ?? undefined
}

export function subst(v: string, c: { own: Map<string, string>; inh: Inh }, depth = 0): string | undefined {
  for (let guard = 0; guard < 60; guard++) {
    const at = v.search(/\b(var|env)\(/)
    if (at < 0) return v
    let i = v.indexOf("(", at) + 1,
      d = 1,
      comma = -1
    const from = i
    for (; d; i++) {
      const ch = v[i]
      if (ch === undefined) return undefined
      if (ch === "(") d++
      else if (ch === ")") d--
      else if (ch === "," && d === 1 && comma < 0) comma = i
    }
    const name = v.slice(from, comma < 0 ? i - 1 : comma).trim(),
      back = comma < 0 ? undefined : v.slice(comma + 1, i - 1).trim()
    let x = v[at] === "e" ? undefined : lookup(name, c)
    if (x !== undefined && depth < 20) x = subst(x, c, depth + 1)
    if (x === undefined || x === "initial")
      x = back === undefined ? (v[at] === "e" ? "0px" : undefined) : subst(back, c, depth + 1)
    if (x === undefined) return undefined
    v = v.slice(0, at) + x + v.slice(i)
  }
  return v
}
