import { Growing } from "./growing.ts"

export const OBJECT = 0
export const ARRAY = 1
export const STRING = 2
export const NUMBER = 3
export const WORD = 4
export const BROKEN = 5
const KEYED = 8
const NONE = 0xffffffff

export type JsonProblem = "end" | "string" | "value" | "key" | "colon" | "comma" | "after"

export interface JsonFault {
  readonly at: number
  readonly problem: JsonProblem
}

export interface JsonTree {
  readonly text: string
  readonly lines: boolean
  readonly kinds: Uint8Array<ArrayBuffer>
  readonly names: Uint32Array<ArrayBuffer>
  readonly starts: Uint32Array<ArrayBuffer>
  readonly ends: Uint32Array<ArrayBuffer>
  readonly nexts: Uint32Array<ArrayBuffer>
  readonly counts: Uint32Array<ArrayBuffer>
  readonly fault: JsonFault | null
  readonly brokenLines: number
}

export const kindOf = (tree: JsonTree, node: number): number => (tree.kinds[node] as number) & 7
export const isBranch = (tree: JsonTree, node: number): boolean => kindOf(tree, node) <= ARRAY
export const isKeyed = (tree: JsonTree, node: number): boolean => ((tree.kinds[node] as number) & KEYED) !== 0

const WORDS = /true|false|null|NaN|-?Infinity|undefined/y
const NUMBERS = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y

function skipBlank(text: string, from: number, end: number): number {
  let at = from
  while (at < end) {
    const code = text.charCodeAt(at)
    if (code === 32 || code === 10 || code === 13 || code === 9 || code === 0xfeff) at++
    else if (code === 47 && text.charCodeAt(at + 1) === 47) {
      const line = text.indexOf("\n", at)
      at = line < 0 ? end : line
    } else if (code === 47 && text.charCodeAt(at + 1) === 42) {
      const close = text.indexOf("*/", at + 2)
      at = close < 0 ? end : close + 2
    } else break
  }
  return Math.min(at, end)
}

export function stringEnd(text: string, from: number, end = text.length): number {
  for (let at = from + 1; at < end; at++) {
    const code = text.charCodeAt(at)
    if (code === 34) return at + 1
    if (code === 92) at++
    else if (code === 10) return -1
  }
  return -1
}

class Builder {
  readonly kinds = new Growing()
  readonly names = new Growing()
  readonly starts = new Growing()
  readonly ends = new Growing()
  readonly nexts = new Growing()
  readonly counts = new Growing()

  add(kind: number, name: number, keyed: boolean, start: number, end: number): number {
    this.kinds.push(kind | (keyed ? KEYED : 0))
    this.names.push(name)
    this.starts.push(start)
    this.ends.push(end)
    this.counts.push(0)
    this.nexts.push(this.kinds.length)
    return this.kinds.length - 1
  }

  cutTo(length: number): void {
    for (const list of [this.kinds, this.names, this.starts, this.ends, this.nexts, this.counts]) list.length = length
  }

  value(text: string, from: number, end: number, rootName: number): JsonFault | null {
    const open: { node: number; close: number }[] = []
    let at = from
    let fault: JsonFault | null = null
    const fail = (where: number, problem: JsonProblem) => {
      fault = { at: Math.min(where, end), problem: where >= end ? "end" : problem }
    }
    while (!fault) {
      at = skipBlank(text, at, end)
      const parent = open.at(-1)
      let name = rootName
      let keyed = false
      if (parent) {
        if (text.charCodeAt(at) === parent.close && at < end) {
          at++
          this.close(parent.node, at)
          open.pop()
          if (open.length === 0) break
          at = skipBlank(text, at, end)
          if (text.charCodeAt(at) === 44) at++
          else if (text.charCodeAt(at) !== open.at(-1)?.close) fail(at, "comma")
          continue
        }
        name = this.counts.get(parent.node)
        if (parent.close === 125) {
          if (text.charCodeAt(at) !== 34) {
            fail(at, "key")
            break
          }
          const keyEnd = stringEnd(text, at, end)
          if (keyEnd < 0) {
            fail(at, "string")
            break
          }
          name = at
          keyed = true
          at = skipBlank(text, keyEnd, end)
          if (text.charCodeAt(at) !== 58 || at >= end) {
            fail(at, "colon")
            break
          }
          at = skipBlank(text, at + 1, end)
        }
        this.counts.set(parent.node, this.counts.get(parent.node) + 1)
      }
      const code = at < end ? text.charCodeAt(at) : 0
      if (code === 123 || code === 91) {
        const node = this.add(code === 123 ? OBJECT : ARRAY, name, keyed, at, end)
        open.push({ node, close: code === 123 ? 125 : 93 })
        at++
        continue
      }
      let kind = STRING
      let stop = -1
      if (code === 34) stop = stringEnd(text, at, end)
      else {
        for (const [match, as] of [
          [NUMBERS, NUMBER],
          [WORDS, WORD],
        ] as const) {
          match.lastIndex = at
          const found = stop < 0 ? match.exec(text) : null
          if (!found) continue
          kind = as
          stop = at + found[0].length
        }
      }
      if (stop < 0 || stop > end) {
        if (parent) this.counts.set(parent.node, this.counts.get(parent.node) - 1)
        fail(at, code === 34 ? "string" : "value")
        break
      }
      this.add(kind, name, keyed, at, stop)
      at = stop
      if (!parent) break
      at = skipBlank(text, at, end)
      if (at < end && text.charCodeAt(at) === 44) at++
      else if (at >= end || text.charCodeAt(at) !== parent.close) fail(at, "comma")
    }
    for (const { node } of open) this.close(node, end)
    if (fault) return fault
    at = skipBlank(text, at, end)
    return at < end ? { at, problem: "after" } : null
  }

  close(node: number, end: number): void {
    this.ends.set(node, end)
    this.nexts.set(node, this.kinds.length)
  }

  done(text: string, lines: boolean, fault: JsonFault | null, brokenLines: number): JsonTree {
    return {
      text,
      lines,
      kinds: Uint8Array.from(this.kinds.done()),
      names: this.names.done(),
      starts: this.starts.done(),
      ends: this.ends.done(),
      nexts: this.nexts.done(),
      counts: this.counts.done(),
      fault,
      brokenLines,
    }
  }
}

export function parseJson(text: string): JsonTree {
  const build = new Builder()
  const fault = build.value(text, 0, text.length, NONE)
  return build.done(text, false, fault, 0)
}

export function parseJsonLines(text: string): JsonTree {
  const build = new Builder()
  const root = build.add(ARRAY, NONE, false, 0, text.length)
  let broken = 0
  let count = 0
  let line = 0
  for (let at = 0; at < text.length; line++) {
    const newline = text.indexOf("\n", at)
    const end = newline < 0 ? text.length : newline
    const from = skipBlank(text, at, end)
    if (from < end) {
      const node = build.kinds.length
      if (build.value(text, from, end, line)) {
        build.cutTo(node)
        build.add(BROKEN, line, false, from, end)
        broken++
      }
      count++
    }
    at = end + 1
  }
  build.counts.set(root, count)
  build.close(root, text.length)
  return build.done(text, true, null, broken)
}

export function placeOf(text: string, at: number): { readonly line: number; readonly column: number } {
  let line = 1
  let from = 0
  for (let next = text.indexOf("\n"); next >= 0 && next < at; next = text.indexOf("\n", next + 1)) {
    line++
    from = next + 1
  }
  return { line, column: at - from + 1 }
}
