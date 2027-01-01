import {
  BLOCK_GAP,
  BLOCK_MIN_H,
  type BlockNode,
  type Blocks,
  type Dir,
  type Edge,
  type Leaf,
  type Split,
  leafOf,
  leafWith,
  leavesOf,
  mapLeaves,
  minWidthOf,
  moveBetween,
  splitOff,
  splitRoot,
} from "./block-model.ts"

function minAlong(node: BlockNode, dir: Dir): number {
  if (node.kind === "leaf") return dir === "row" ? minWidthOf(node) : BLOCK_MIN_H
  const each = node.children.map((child) => minAlong(child, dir))
  return node.dir === dir ? each.reduce((a, b) => a + b, 0) + BLOCK_GAP * (each.length - 1) : Math.max(...each)
}

function hasSplit(node: BlockNode, dir: Dir): boolean {
  return node.kind === "split" && (node.dir === dir || node.children.some((child) => hasSplit(child, dir)))
}

type Leads = readonly (string | undefined)[]

function absorb(into: BlockNode, from: BlockNode, leads: Leads): BlockNode {
  const tabs = leavesOf(from).flatMap((one) => one.tabs)
  const last = leavesOf(into).at(-1) as Leaf
  const lead = leads.find((tab) => tab && (tabs.includes(tab) || last.tabs.includes(tab)))
  return mapLeaves(into, (one) =>
    one.id === last.id
      ? { ...one, tabs: [...one.tabs, ...tabs], active: lead && tabs.includes(lead) ? lead : one.active }
      : one,
  )
}

function squeeze(node: BlockNode, dir: Dir, leads: Leads): BlockNode {
  if (node.kind === "leaf") return node
  const deeper = node.children
    .map((child, at) => ({ at, min: hasSplit(child, dir) ? minAlong(child, dir) : -1 }))
    .filter((one) => one.min >= 0)
    .sort((a, b) => b.min - a.min || b.at - a.at)[0]
  if (deeper)
    return {
      ...node,
      children: node.children.map((child, i) => (i === deeper.at ? squeeze(child, dir, leads) : child)),
    }
  if (node.dir !== dir) return node
  const [into, gone] = node.children.slice(-2) as [BlockNode, BlockNode]
  const children = [...node.children.slice(0, -2), absorb(into, gone, leads)]
  if (children.length === 1) return children[0] as BlockNode
  return {
    ...node,
    children,
    weights: [...node.weights.slice(0, -2), (node.weights.at(-2) ?? 1) + (node.weights.at(-1) ?? 1)],
  }
}

export function shares(weights: readonly number[], room: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  return weights.map((w) => (w / sum) * room)
}

export function fit(root: BlockNode, w: number, h: number, ...leads: Leads): BlockNode {
  let node = root
  for (const dir of ["row", "col"] as const) {
    const room = dir === "row" ? w : h
    while (minAlong(node, dir) > room) {
      const next = squeeze(node, dir, leads)
      if (next === node) break
      node = next
    }
  }
  return node
}

export interface Size {
  readonly w: number
  readonly h: number
}

export function drawnRoot(blocks: Blocks, size: Size | null): BlockNode {
  const zoomed = blocks.zoom ? leafOf(blocks, blocks.zoom) : undefined
  if (zoomed || !size) return zoomed ?? blocks.root
  const held = leafOf(blocks, blocks.focus)?.active ?? undefined
  const used = blocks.used?.filter((tab) => leafWith(blocks, tab)?.active === tab) ?? []
  const front = blocks.front && leafWith(blocks, blocks.front) ? blocks.front : undefined
  return fit(blocks.root, size.w, size.h, front, ...used, held)
}

export function splitAt(root: BlockNode, path: readonly number[]): Split | undefined {
  const node = path.reduce<BlockNode | undefined>((at, i) => (at?.kind === "split" ? at.children[i] : undefined), root)
  return node?.kind === "split" ? node : undefined
}

function fitSizes(kids: readonly BlockNode[], weights: readonly number[], dir: Dir, room: number): number[] {
  const free = room - BLOCK_GAP * (kids.length - 1)
  const mins = kids.map((kid) => minAlong(kid, dir))
  const held = new Set<number>()
  let sizes = shares(weights, free)
  for (let pass = 0; pass < kids.length; pass++) {
    const short = sizes.flatMap((size, i) => (!held.has(i) && size < (mins[i] as number) ? [i] : []))
    if (short.length === 0) break
    for (const i of short) held.add(i)
    const fixed = mins.reduce((sum, min, i) => sum + (held.has(i) ? min : 0), 0)
    const loose = weights.reduce((sum, w, i) => sum + (held.has(i) ? 0 : w), 0) || 1
    sizes = sizes.map((_size, i) =>
      held.has(i) ? (mins[i] as number) : ((weights[i] as number) / loose) * (free - fixed),
    )
  }
  return sizes
}

export interface Box {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface LeafBox extends Box {
  readonly leaf: Leaf
}

export interface DividerBox extends Box {
  readonly path: readonly number[]
  readonly index: number
  readonly dir: Dir
  readonly sizes: readonly number[]
  readonly mins: readonly number[]
}

function wholePixels(sizes: readonly number[]): number[] {
  let at = 0
  let edge = 0
  return sizes.map((size) => {
    at += size
    const next = Math.round(at)
    const whole = next - edge
    edge = next
    return whole
  })
}

export function layout(root: BlockNode, w: number, h: number): { leaves: LeafBox[]; dividers: DividerBox[] } {
  const leaves: LeafBox[] = []
  const dividers: DividerBox[] = []
  const walk = (node: BlockNode, box: Box, path: readonly number[]): void => {
    if (node.kind === "leaf") {
      leaves.push({ leaf: node, ...box })
      return
    }
    const row = node.dir === "row"
    const sizes = wholePixels(fitSizes(node.children, node.weights, node.dir, row ? box.w : box.h))
    const mins = node.children.map((kid) => minAlong(kid, node.dir))
    let at = row ? box.x : box.y
    node.children.forEach((child, i) => {
      const size = sizes[i] as number
      walk(child, row ? { ...box, x: at, w: size } : { ...box, y: at, h: size }, [...path, i])
      at += size
      if (i < node.children.length - 1) {
        dividers.push({
          ...(row ? { x: at, y: box.y, w: BLOCK_GAP, h: box.h } : { x: box.x, y: at, w: box.w, h: BLOCK_GAP }),
          path,
          index: i,
          dir: node.dir,
          sizes,
          mins,
        })
        at += BLOCK_GAP
      }
    })
  }
  walk(root, { x: 0, y: 0, w, h }, [])
  return { leaves, dividers }
}

export type Drop =
  | { readonly kind: "tab"; readonly leaf: string; readonly index: number }
  | { readonly kind: "edge"; readonly leaf: string; readonly edge: Edge }
  | { readonly kind: "root"; readonly edge: Edge }

export const ROOT_EDGE_PX = 18

export function rootDropAt(w: number, h: number, x: number, y: number): Edge | null {
  const near = Math.min(x, w - x, y, h - y)
  if (near > ROOT_EDGE_PX) return null
  return near === x ? "left" : near === w - x ? "right" : near === y ? "up" : "down"
}

export function rootDropBox(w: number, h: number, edge: Edge, share = 1 / 3): Box {
  if (edge === "left") return { x: 0, y: 0, w: w * share, h }
  if (edge === "right") return { x: w * (1 - share), y: 0, w: w * share, h }
  if (edge === "up") return { x: 0, y: 0, w, h: h * share }
  return { x: 0, y: h * (1 - share), w, h: h * share }
}

const EDGE_SHARE = 0.26

export function dropAt(box: LeafBox, headH: number, x: number, y: number): Drop {
  const dx = (x - box.x) / box.w
  const dy = (y - box.y - headH) / Math.max(1, box.h - headH)
  if (y - box.y < headH) return { kind: "tab", leaf: box.leaf.id, index: box.leaf.tabs.length }
  const near = Math.min(dx, 1 - dx, dy, 1 - dy)
  if (near > EDGE_SHARE) return { kind: "tab", leaf: box.leaf.id, index: box.leaf.tabs.length }
  const edge: Edge = near === dx ? "left" : near === 1 - dx ? "right" : near === dy ? "up" : "down"
  return { kind: "edge", leaf: box.leaf.id, edge }
}

export function dropBox(box: LeafBox, drop: Drop): Box {
  if (drop.kind !== "edge") return { x: box.x, y: box.y, w: box.w, h: box.h }
  const body = { x: box.x, y: box.y, w: box.w, h: box.h }
  if (drop.edge === "left") return { ...body, w: box.w / 2 }
  if (drop.edge === "right") return { ...body, x: box.x + box.w / 2, w: box.w / 2 }
  if (drop.edge === "up") return { ...body, h: box.h / 2 }
  return { ...body, y: box.y + box.h / 2, h: box.h / 2 }
}

export function applyDrop(
  blocks: Blocks,
  tab: string,
  drop: Drop,
  drawn: readonly Leaf[] = leavesOf(blocks.root),
): Blocks {
  if (drop.kind === "root") return splitRoot(blocks, tab, drop.edge)
  const tabs = drawn.find((one) => one.id === drop.leaf)?.tabs ?? []
  return drop.kind === "tab"
    ? moveBetween(blocks, tab, tabs, drop.index)
    : splitOff(blocks, tab, drop.leaf, drop.edge, tabs)
}
