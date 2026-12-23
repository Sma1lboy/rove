import { Fragment, type Node as PmNode } from "@tiptap/pm/model"
import type { Transaction } from "@tiptap/pm/state"
import { ReplaceStep } from "@tiptap/pm/transform"
import { childrenOf } from "./markdown/document.ts"
import { isBlank } from "./markdown/to-ast.ts"

interface Gap {
  readonly at: number
  readonly old: readonly PmNode[]
  readonly next: readonly PmNode[]
}

type Change = Gap | { readonly at: number; readonly markup: PmNode }

export const sizeOf = (nodes: readonly PmNode[]): number => nodes.reduce((sum, node) => sum + node.nodeSize, 0)

const same = (a: PmNode | undefined, b: PmNode | undefined): boolean => a === b || (!!a && !!b && a.eq(b))

function alike(a: PmNode, b: PmNode): boolean {
  const words = (node: PmNode) => node.isTextblock && !node.type.spec.code
  if (a.type !== b.type && !(words(a) && words(b))) return false
  if (!a.isTextblock) {
    const [ends, others] = [a, b].map((node) => [node.firstChild, node.lastChild])
    return !!ends?.some((one) => one && others?.some((two) => two && (one.eq(two) || alike(one, two))))
  }
  const [x, y] = [a.textContent, b.textContent]
  const short = Math.min(x.length, y.length)
  let head = 0
  while (head < short && x[head] === y[head]) head++
  let tail = 0
  while (tail < short - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  return (head + tail) * 2 > short
}

function gaps(before: readonly PmNode[], after: readonly PmNode[], base: number): Gap[] {
  const most = Math.min(before.length, after.length)
  let head = 0
  while (head < most && same(before[head], after[head])) head++
  let tail = 0
  while (tail < most - head && same(before[before.length - 1 - tail], after[after.length - 1 - tail])) tail++
  const [oldEnd, newEnd] = [before.length - tail, after.length - tail]
  const places = new Map<string, number[]>()
  for (let i = head; i < oldEnd; i++) {
    const key = (before[i] as PmNode).textContent
    places.set(key, [...(places.get(key) ?? []), i])
  }
  const out: Gap[] = []
  let [from, taken, start] = [head, head, base + sizeOf(before.slice(0, head))]
  const close = (until: number, next: number) => {
    const old = before.slice(from, until)
    if (old.length || next > taken) out.push({ at: start, old, next: after.slice(taken, next) })
    start += sizeOf(old)
  }
  for (let i = head; i < newEnd; i++) {
    const node = after[i] as PmNode
    const at = places.get(node.textContent)?.find((k) => k >= from && same(before[k], node))
    if (at === undefined) continue
    close(at, i)
    start += node.nodeSize
    from = at + 1
    taken = i + 1
  }
  close(oldEnd, newEnd)
  return out
}

function paired(gap: Gap): Change[] {
  const { old, next } = gap
  const only = old.length === 1 && next.length === 1 && old[0]?.type === next[0]?.type
  const out: Change[] = []
  let [at, from, taken] = [gap.at, 0, 0]
  const rest = (until: number, to: number) => {
    const gone = old.slice(from, until)
    if (gone.length || to > taken) out.push({ at, old: gone, next: next.slice(taken, to) })
    at += sizeOf(gone)
  }
  old.forEach((was, i) => {
    const k = next.findIndex((now, j) => j >= taken && (only || alike(was, now)))
    const now = next[k]
    if (!now) return
    rest(i, k)
    if (!was.sameMarkup(now)) out.push({ at, markup: now })
    if (was.isTextblock || was.isLeaf) out.push({ at, old: [was], next: [was.copy(now.content)] })
    else out.push(...gaps(childrenOf(was), childrenOf(now), at + 1).flatMap(paired))
    at += was.nodeSize
    from = i + 1
    taken = k + 1
  })
  rest(old.length, next.length)
  return out
}

function withoutBlanks(gap: Gap): Gap[] {
  let { at, old } = gap
  while (old[0] && isBlank(old[0])) {
    at += old[0].nodeSize
    old = old.slice(1)
  }
  while (old.length && isBlank(old[old.length - 1] as PmNode)) old = old.slice(0, -1)
  return old.length || gap.next.length ? [{ at, old, next: gap.next }] : []
}

function apply(tr: Transaction, change: Change): void {
  const { at } = change
  if ("markup" in change) {
    tr.setNodeMarkup(at, change.markup.type, change.markup.attrs)
    return
  }
  const was = Fragment.from([...change.old])
  const now = Fragment.from([...change.next])
  const start = was.findDiffStart(now)
  const end = was.findDiffEnd(now)
  if (start === null || !end) return
  const overlap = Math.max(0, start - Math.min(end.a, end.b))
  const slice = tr.doc
    .resolve(at)
    .parent.type.create(null, now)
    .slice(start, end.b + overlap)
  const fine = tr.maybeStep(new ReplaceStep(at + start, at + end.a + overlap, slice))
  if (fine.failed) tr.replaceWith(at, at + was.size, now)
}

export function replaceText(tr: Transaction, target: readonly PmNode[]): void {
  const matches = () => {
    const now = childrenOf(tr.doc).filter((node) => !isBlank(node))
    const want = target.filter((node) => !isBlank(node))
    return now.length === want.length && now.every((node, i) => node.eq(want[i] as PmNode))
  }
  const found = gaps(childrenOf(tr.doc), target, 0).flatMap(withoutBlanks).flatMap(paired)
  for (const change of found.reverse()) apply(tr, change)
  if (!matches()) tr.replaceWith(0, tr.doc.content.size, [...target])
  if (tr.doc.childCount === 0) tr.insert(0, tr.doc.type.schema.nodes.paragraph?.create() as PmNode)
}
