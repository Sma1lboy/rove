import { type JsonTree, STRING, isBranch, isKeyed, kindOf, parseJson, parseJsonLines, stringEnd } from "./json-parse.ts"

export const MAX_HITS = 10_000
const OPEN_ROWS = 200
const SHOWN_CHARS = 400

export function readJson(path: string, text: string): JsonTree {
  const lines = /\.(?:jsonl|ndjson)$/i.test(path)
  const tree = lines ? parseJsonLines(text) : parseJson(text)
  if (!lines && tree.fault?.problem === "after") {
    const asLines = parseJsonLines(text)
    if (asLines.brokenLines === 0) return asLines
  }
  if (lines && tree.brokenLines * 2 > (tree.counts[0] as number)) {
    const whole = parseJson(text)
    if (!whole.fault) return whole
  }
  return tree
}

export function firstOpen(tree: JsonTree): Uint8Array<ArrayBuffer> {
  const open = new Uint8Array(tree.kinds.length)
  let level = tree.kinds.length > 0 ? [0] : []
  let rows = level.length
  for (;;) {
    const inside: number[] = []
    let more = 0
    for (const node of level) if (isBranch(tree, node)) more += tree.counts[node] as number
    if (more === 0 || (rows > 1 && (rows + more > OPEN_ROWS || tree.lines))) return open
    for (const node of level) {
      if (!isBranch(tree, node)) continue
      open[node] = 1
      if (more > OPEN_ROWS) continue
      for (let at = node + 1; at < (tree.nexts[node] as number); at = tree.nexts[at] as number) inside.push(at)
    }
    rows += more
    if (more > OPEN_ROWS) return open
    level = inside
  }
}

export interface Rows {
  readonly nodes: Uint32Array<ArrayBuffer>
  readonly depths: Uint16Array<ArrayBuffer>
}

export function shownRows(tree: JsonTree, open: Uint8Array): Rows {
  const total = tree.kinds.length
  let count = 0
  for (let at = 0; at < total; at = open[at] ? at + 1 : (tree.nexts[at] as number)) count++
  const nodes = new Uint32Array(count)
  const depths = new Uint16Array(count)
  const ends: number[] = []
  let row = 0
  for (let at = 0; at < total; at = open[at] ? at + 1 : (tree.nexts[at] as number)) {
    while (ends.length > 0 && at >= (ends.at(-1) as number)) ends.pop()
    nodes[row] = at
    depths[row++] = Math.min(ends.length, 0xffff)
    if (open[at] && isBranch(tree, at)) ends.push(tree.nexts[at] as number)
  }
  return { nodes, depths }
}

export function parentsOf(tree: JsonTree, node: number): number[] {
  const parents: number[] = []
  let at = 0
  while (at < node) {
    if (node < (tree.nexts[at] as number)) {
      parents.push(at)
      at++
    } else at = tree.nexts[at] as number
  }
  return parents
}

export function plainString(raw: string): string {
  try {
    return JSON.parse(raw)
  } catch {
    return raw.replace(/^"/, "").replace(/"$/, "")
  }
}

function cutString(text: string, start: number, end: number): string {
  if (end - start <= SHOWN_CHARS) return plainString(text.slice(start, end))
  const head = text.slice(start, start + SHOWN_CHARS)
  for (let drop = 0; drop < 8; drop++) {
    try {
      return `${JSON.parse(`${head.slice(0, head.length - drop)}"`)}…`
    } catch {}
  }
  return `${head.slice(1)}…`
}

export const keyText = (tree: JsonTree, node: number): string => {
  const at = tree.names[node] as number
  return cutString(tree.text, at, stringEnd(tree.text, at))
}

export function valueText(tree: JsonTree, node: number): string {
  const start = tree.starts[node] as number
  const end = tree.ends[node] as number
  if (kindOf(tree, node) === STRING) return cutString(tree.text, start, end)
  if (end - start <= SHOWN_CHARS) return tree.text.slice(start, end)
  return `${tree.text.slice(start, start + SHOWN_CHARS)}…`
}

export function fullValue(tree: JsonTree, node: number): string {
  const raw = tree.text.slice(tree.starts[node], tree.ends[node])
  return kindOf(tree, node) === STRING ? plainString(raw) : raw
}

export function pathOf(tree: JsonTree, node: number): string {
  const steps = [...parentsOf(tree, node), node].slice(1)
  let path = "$"
  for (const step of steps) {
    if (!isKeyed(tree, step)) path += `[${tree.names[step]}]`
    else {
      const at = tree.names[step] as number
      const key = plainString(tree.text.slice(at, stringEnd(tree.text, at)))
      path += /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`
    }
  }
  return path
}

const nameKey = (tree: JsonTree, node: number): string | number => {
  const at = tree.names[node] as number
  return isKeyed(tree, node) ? tree.text.slice(at, stringEnd(tree.text, at)) : at
}

export function carryOpen(from: JsonTree, open: Uint8Array, to: JsonTree): Uint8Array<ArrayBuffer> {
  if (from.lines !== to.lines || from.kinds.length === 0 || to.kinds.length === 0) return firstOpen(to)
  const next = new Uint8Array(to.kinds.length)
  const pairs: [number, number][] = [[0, 0]]
  for (let pair = pairs.pop(); pair; pair = pairs.pop()) {
    const [was, now] = pair
    if (!open[was] || !isBranch(to, now)) continue
    next[now] = 1
    const wanted = new Map<string | number, number>()
    for (let at = was + 1; at < (from.nexts[was] as number); at = from.nexts[at] as number)
      if (open[at]) wanted.set(nameKey(from, at), at)
    if (wanted.size === 0) continue
    for (let at = now + 1; at < (to.nexts[now] as number); at = to.nexts[at] as number) {
      const old = wanted.get(nameKey(to, at))
      if (old !== undefined) pairs.push([old, at])
    }
  }
  return next
}

const ESCAPES: Readonly<Record<string, string>> = { '"': '\\\\"', "\\": "\\\\\\\\", "/": "\\\\?/" }

function needle(query: string): RegExp {
  let source = ""
  for (const char of query) {
    const code = char.charCodeAt(0)
    if (ESCAPES[char]) source += ESCAPES[char]
    else if (code < 128) source += char.replace(/[$()*+.?[\]^{|}-]/, "\\$&")
    else {
      const units = Array.from({ length: char.length }, (_, i) => char.charCodeAt(i).toString(16).padStart(4, "0"))
      source += `(?:${char}|${units.map((unit) => `\\\\u${unit}`).join("")})`
    }
  }
  return new RegExp(source, "gi")
}

export function findNodes(tree: JsonTree, query: string): Uint32Array<ArrayBuffer> {
  const asked = query.trim()
  const hits: number[] = []
  if (asked === "") return new Uint32Array()
  const from = (node: number) => (isKeyed(tree, node) ? tree.names[node] : tree.starts[node]) as number
  const find = needle(asked)
  const total = tree.kinds.length
  for (let hit = find.exec(tree.text); hit && hits.length < MAX_HITS; hit = find.exec(tree.text)) {
    let low = 0
    let high = total - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (from(mid) <= hit.index) low = mid
      else high = mid - 1
    }
    const start = tree.starts[low] as number
    const inKey = isKeyed(tree, low) && hit.index < stringEnd(tree.text, tree.names[low] as number)
    const inValue = !isBranch(tree, low) && hit.index >= start && hit.index < (tree.ends[low] as number)
    if ((inKey || inValue) && hits.at(-1) !== low) hits.push(low)
  }
  return Uint32Array.from(hits)
}
