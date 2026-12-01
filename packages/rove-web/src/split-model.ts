import type { SplitNodeView, SplitView, TabRow } from "rove-bridge/protocol"

export interface LeafView {
  readonly id: string
  readonly title: string | null
  readonly own: boolean
  readonly engineName?: string
}

export function leavesOf(node: SplitNodeView): readonly LeafView[] {
  return node.kind === "leaf" ? [node] : node.children.flatMap(leavesOf)
}

export function isSplit(split: SplitView | undefined | null): boolean {
  return !!split && leavesOf(split.root).length > 1
}

export interface LeafBox {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly left: boolean
  readonly top: boolean
}

export function layoutSplit(root: SplitNodeView): readonly LeafBox[] {
  const out: LeafBox[] = []
  const place = (node: SplitNodeView, x: number, y: number, w: number, h: number, left: boolean, top: boolean) => {
    if (node.kind === "leaf") {
      out.push({ id: node.id, x, y, w, h, left, top })
      return
    }
    const n = node.children.length
    node.children.forEach((child, i) => {
      if (node.orientation === "row") place(child, x + (w * i) / n, y, w / n, h, i > 0 || left, top)
      else place(child, x, y + (h * i) / n, w, h / n, left, i > 0 || top)
    })
  }
  place(root, 0, 0, 1, 1, false, false)
  return out
}

export function cycleLeaf(split: SplitView, from: string, delta: 1 | -1 = 1): string {
  const order = leavesOf(split.root).map((leaf) => leaf.id)
  const at = order.indexOf(from)
  return order[(Math.max(0, at) + delta + order.length) % order.length] ?? from
}

export function leafNames(split: SplitView, tabLabel: string): ReadonlyMap<string, string> {
  const seen = new Map<string, number>()
  const names = new Map<string, string>()
  for (const leaf of leavesOf(split.root)) {
    if (leaf.title) {
      names.set(leaf.id, leaf.title)
      continue
    }
    const base = leaf.own ? tabLabel : (leaf.engineName ?? "shell")
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    names.set(leaf.id, n === 1 ? base : `${base} ${n}`)
  }
  return names
}

export function hostsEngine(tab: TabRow, split: SplitView, leaf: string): boolean {
  return tab.kind === "engine" && leavesOf(split.root).some((l) => l.id === leaf && l.own)
}

export function hasLivePane(tab: TabRow): boolean {
  return tab.alive !== false || (!!tab.split && !leavesOf(tab.split.root).some((l) => l.own))
}

export function leafSignature(split: SplitView): string {
  return leavesOf(split.root)
    .map((leaf) => leaf.id)
    .join(",")
}
