export type Dir = "row" | "col"
export type Edge = "left" | "right" | "up" | "down"
export type Home = "main" | "side"

export interface Leaf {
  readonly kind: "leaf"
  readonly id: string
  readonly tabs: readonly string[]
  readonly active: string | null
}

export interface Split {
  readonly kind: "split"
  readonly dir: Dir
  readonly children: readonly BlockNode[]
  readonly weights: readonly number[]
}

export type BlockNode = Leaf | Split

export interface Blocks {
  readonly root: BlockNode
  readonly focus: string
  readonly side?: string
  readonly zoom?: string
  readonly front?: string
  readonly next: number
}

const BLOCK_MIN_W = 320
const VIEW_MIN_W = 250
const LIST_MIN_W = 200
const LISTS: ReadonlySet<string> = new Set(["files", "quota"])
export const BLOCK_MIN_H = 150
export const BLOCK_GAP = 8
export const SIDE_SHARE = 0.46
export const WIDE_SHARE = 0.4
export const LIST_SHARE = 0.2
const isPage = (tab: string): boolean => tab.startsWith("page:")

const leaf = (id: string, tabs: readonly string[] = [], active: string | null = tabs[0] ?? null): Leaf => ({
  kind: "leaf",
  id,
  tabs,
  active,
})

export function newBlocks(tabs: readonly string[] = []): Blocks {
  return { root: leaf("b1", tabs), focus: "b1", next: 2 }
}

export function leavesOf(node: BlockNode): readonly Leaf[] {
  return node.kind === "leaf" ? [node] : node.children.flatMap(leavesOf)
}

export function leafOf(blocks: Blocks, id: string): Leaf | undefined {
  return leavesOf(blocks.root).find((one) => one.id === id)
}

export function leafWith(blocks: Blocks, tab: string): Leaf | undefined {
  return leavesOf(blocks.root).find((one) => one.tabs.includes(tab))
}

export const tabsOf = (blocks: Blocks): readonly string[] => leavesOf(blocks.root).flatMap((one) => one.tabs)

const isSession = (tab: string): boolean => tab.startsWith("chat:") || tab.startsWith("term:")

export function minWidthOf(one: Leaf): number {
  if (one.tabs.length === 0 || one.tabs.some((tab) => isSession(tab) || tab === "none")) return BLOCK_MIN_W
  return one.tabs.every((tab) => LISTS.has(tab)) ? LIST_MIN_W : VIEW_MIN_W
}

export function mainLeaf(blocks: Blocks): Leaf {
  const all = leavesOf(blocks.root)
  return all.find((one) => one.tabs.some(isSession)) ?? (all[0] as Leaf)
}

export function sideLeaf(blocks: Blocks): Leaf | undefined {
  const main = mainLeaf(blocks)
  const others = leavesOf(blocks.root).filter((one) => one.id !== main.id)
  return others.find((one) => one.id === blocks.side) ?? others.find((one) => !one.tabs.every(isSession)) ?? others[0]
}

export function mapLeaves(node: BlockNode, edit: (one: Leaf) => Leaf): BlockNode {
  if (node.kind === "leaf") return edit(node)
  return { ...node, children: node.children.map((child) => mapLeaves(child, edit)) }
}

function tidy(node: BlockNode): BlockNode | null {
  if (node.kind === "leaf") return node.tabs.length > 0 ? node : null
  const kept: BlockNode[] = []
  const weights: number[] = []
  node.children.forEach((child, i) => {
    const next = tidy(child)
    if (!next) return
    const weight = node.weights[i] ?? 1
    if (next.kind === "split" && next.dir === node.dir) {
      const sum = next.weights.reduce((a, b) => a + b, 0) || 1
      next.children.forEach((inner, j) => {
        kept.push(inner)
        weights.push((weight * (next.weights[j] ?? 1)) / sum)
      })
      return
    }
    kept.push(next)
    weights.push(weight)
  })
  if (kept.length === 0) return null
  if (kept.length === 1) return kept[0] as BlockNode
  return { ...node, children: kept, weights }
}

function settle(blocks: Blocks, root: BlockNode | null): Blocks {
  const next = root ?? leaf("b1")
  const all = leavesOf(next)
  const has = (id: string | undefined): boolean => !!id && all.some((one) => one.id === id)
  const { side, zoom, front, ...rest } = blocks
  return {
    ...rest,
    root: next,
    focus: has(blocks.focus) ? blocks.focus : (all[0] as Leaf).id,
    ...(has(side) ? { side } : {}),
    ...(has(zoom) && all.length > 1 ? { zoom } : {}),
    ...(front && all.some((one) => one.tabs.includes(front)) ? { front } : {}),
  }
}

function surfaced(blocks: Blocks, tab: string): Blocks {
  const at = leafWith(blocks, tab)
  if (!at) return blocks
  const { zoom, ...rest } = blocks
  return { ...rest, front: tab, ...(zoom === at.id ? { zoom } : {}) }
}

function without(node: BlockNode, tab: string): BlockNode {
  return mapLeaves(node, (one) => {
    if (!one.tabs.includes(tab)) return one
    const at = one.tabs.indexOf(tab)
    const tabs = one.tabs.filter((id) => id !== tab)
    const active = one.active === tab ? (tabs[Math.min(at, tabs.length - 1)] ?? null) : one.active
    return { ...one, tabs, active }
  })
}

function insert(node: BlockNode, leafId: string, tab: string, index?: number): BlockNode {
  return mapLeaves(node, (one) => {
    if (one.id !== leafId) return one
    const tabs = [...one.tabs]
    tabs.splice(index === undefined ? tabs.length : Math.max(0, Math.min(index, tabs.length)), 0, tab)
    return { ...one, tabs, active: tab }
  })
}

function beside(node: BlockNode, target: string, fresh: Leaf, edge: Edge, share = 0.5): BlockNode {
  const dir: Dir = edge === "left" || edge === "right" ? "row" : "col"
  const before = edge === "left" || edge === "up"
  const pair = (old: BlockNode): Split => ({
    kind: "split",
    dir,
    children: before ? [fresh, old] : [old, fresh],
    weights: before ? [share, 1 - share] : [1 - share, share],
  })
  if (node.kind === "leaf") return node.id === target ? pair(node) : node
  const at = node.children.findIndex((child) => child.kind === "leaf" && child.id === target)
  if (at >= 0 && node.dir === dir) {
    const weight = node.weights[at] ?? 1
    const children = [...node.children]
    const weights = [...node.weights]
    children.splice(before ? at : at + 1, 0, fresh)
    weights.splice(at, 1, ...(before ? [weight * share, weight * (1 - share)] : [weight * (1 - share), weight * share]))
    return { ...node, children, weights }
  }
  return { ...node, children: node.children.map((child) => beside(child, target, fresh, edge, share)) }
}

export function activate(blocks: Blocks, tab: string, focus = true): Blocks {
  const at = leafWith(blocks, tab)
  if (!at) return blocks
  const to = focus ? at.id : blocks.focus
  const seen = blocks.zoom === undefined || blocks.zoom === at.id
  if (at.active === tab && blocks.focus === to && blocks.front === tab && seen) return blocks
  return surfaced(
    {
      ...blocks,
      root:
        at.active === tab
          ? blocks.root
          : mapLeaves(blocks.root, (one) => (one.id === at.id ? { ...one, active: tab } : one)),
      focus: to,
      ...(at.id !== mainLeaf(blocks).id ? { side: at.id } : {}),
    },
    tab,
  )
}

export function focusLeaf(blocks: Blocks, id: string): Blocks {
  const at = leafOf(blocks, id)
  if (!at || (blocks.focus === id && (at.active === null || blocks.front === at.active))) return blocks
  const { front: _was, ...rest } = blocks
  return {
    ...rest,
    focus: id,
    ...(at.active ? { front: at.active } : {}),
    ...(id !== mainLeaf(blocks).id ? { side: id } : {}),
  }
}

export function place(
  blocks: Blocks,
  tab: string,
  where: Home | { leaf: string; index?: number },
  show = true,
): Blocks {
  const open = leafWith(blocks, tab)
  if (open) return show ? activate(blocks, tab) : blocks
  if (typeof where === "object") {
    if (!leafOf(blocks, where.leaf)) return place(blocks, tab, isSession(tab) ? "main" : "side", show)
    return surfaced(settle({ ...blocks, focus: where.leaf }, insert(blocks.root, where.leaf, tab, where.index)), tab)
  }
  const main = mainLeaf(blocks)
  const put = (next: Blocks): Blocks => (show ? surfaced(next, tab) : next)
  if (where === "main") return put({ ...blocks, root: keepActive(insert(blocks.root, main.id, tab), main, show) })
  const side = sideLeaf(blocks)
  const kin = (one: Leaf): boolean => isSession(tab) || (isPage(tab) && one.tabs.some(isPage))
  const home = side && kin(side) ? side : leavesOf(blocks.root).find((one) => one.id !== main.id && kin(one))
  if (home) return put({ ...blocks, root: keepActive(insert(blocks.root, home.id, tab), home, show), side: home.id })
  const views = (one: Leaf): boolean => one.id !== main.id && !one.tabs.every(isSession)
  const near = side && views(side) ? side : leavesOf(blocks.root).find(views)
  if (near) return put(nextTo(blocks, near, tab))
  if (main.tabs.length === 0) return put({ ...blocks, root: insert(blocks.root, main.id, tab) })
  return placeBeside(blocks, tab)
}

function nextTo(blocks: Blocks, side: Leaf, tab: string): Blocks {
  const id = `b${blocks.next}`
  const main = mainLeaf(blocks).id
  const before = !isPage(tab) && side.tabs.some(isPage)
  const split = beside(blocks.root, side.id, leaf(id, [tab]), before ? "left" : "right")
  const kids = split.kind === "split" && split.dir === "row" ? split.children : []
  const pages = kids.map((kid) => kid.kind === "leaf" && kid.id !== main && kid.tabs.some(isPage))
  const first = kids[0]
  const plain =
    kids.length === 3 &&
    first !== undefined &&
    leavesOf(first).some((one) => one.id === main) &&
    pages.filter(Boolean).length === 1
  const root =
    plain && split.kind === "split"
      ? { ...split, weights: pages.map((page, at) => (at === 0 || page ? WIDE_SHARE : LIST_SHARE)) }
      : split
  return { ...blocks, root, side: id, next: blocks.next + 1 }
}

function keepActive(root: BlockNode, was: Leaf, show: boolean): BlockNode {
  if (show || was.active === null) return root
  return mapLeaves(root, (one) => (one.id === was.id ? { ...one, active: was.active } : one))
}

export function placeBeside(blocks: Blocks, tab: string, edge: Edge = "right", share = SIDE_SHARE): Blocks {
  if (leafWith(blocks, tab)) return activate(blocks, tab)
  const id = `b${blocks.next}`
  const fresh = leaf(id, [tab])
  const dir: Dir = edge === "left" || edge === "right" ? "row" : "col"
  const before = edge === "left" || edge === "up"
  const root: BlockNode =
    blocks.root.kind === "split" && blocks.root.dir === dir
      ? {
          ...blocks.root,
          children: before ? [fresh, ...blocks.root.children] : [...blocks.root.children, fresh],
          weights: scaled(blocks.root.weights, share, before),
        }
      : {
          kind: "split",
          dir,
          children: before ? [fresh, blocks.root] : [blocks.root, fresh],
          weights: before ? [share, 1 - share] : [1 - share, share],
        }
  return surfaced({ ...blocks, root, side: id, next: blocks.next + 1 }, tab)
}

function scaled(weights: readonly number[], share: number, before: boolean): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const rest = weights.map((w) => (w / sum) * (1 - share))
  return before ? [share, ...rest] : [...rest, share]
}

export function remove(blocks: Blocks, tab: string): Blocks {
  if (!leafWith(blocks, tab)) return blocks
  return settle(blocks, tidy(without(blocks.root, tab)))
}

export function moveTab(blocks: Blocks, tab: string, to: string, index?: number): Blocks {
  const from = leafWith(blocks, tab)
  if (!from || !leafOf(blocks, to)) return blocks
  const at = from.tabs.indexOf(tab)
  const slot = from.id === to && index !== undefined && index > at ? index - 1 : index
  const root = tidy(insert(without(blocks.root, tab), to, tab, slot))
  return surfaced(settle({ ...blocks, focus: to, ...(to !== mainLeaf(blocks).id ? { side: to } : {}) }, root), tab)
}

export function splitOff(blocks: Blocks, tab: string, target: string, edge: Edge): Blocks {
  const from = leafWith(blocks, tab)
  if (!from || !leafOf(blocks, target)) return blocks
  if (from.id === target && from.tabs.length === 1) return blocks
  const id = `b${blocks.next}`
  const root = tidy(beside(without(blocks.root, tab), target, leaf(id, [tab]), edge))
  return surfaced(settle({ ...blocks, focus: id, side: id, next: blocks.next + 1 }, root), tab)
}

export function splitRoot(blocks: Blocks, tab: string, edge: Edge): Blocks {
  const from = leafWith(blocks, tab)
  if (!from || leavesOf(blocks.root).length < 2) return blocks
  const rest = settle(blocks, tidy(without(blocks.root, tab)))
  const dir: Dir = edge === "left" || edge === "right" ? "row" : "col"
  const count = rest.root.kind === "split" && rest.root.dir === dir ? rest.root.children.length : 1
  return focusLeaf(placeBeside(rest, tab, edge, 1 / (count + 1)), `b${rest.next}`)
}

export function closeLeaf(blocks: Blocks, id: string, keep: (tab: string) => boolean): Blocks {
  const at = leafOf(blocks, id)
  if (!at) return blocks
  const gone = at.tabs.filter((tab) => !keep(tab))
  return gone.reduce((next, tab) => remove(next, tab), blocks)
}

export function zoom(blocks: Blocks, id: string | null): Blocks {
  const { zoom: _was, ...rest } = blocks
  return id && leafOf(blocks, id) && leavesOf(blocks.root).length > 1 ? { ...rest, zoom: id } : rest
}

export function setWeights(blocks: Blocks, path: readonly number[], weights: readonly number[]): Blocks {
  const edit = (node: BlockNode, rest: readonly number[]): BlockNode => {
    if (node.kind === "leaf") return node
    if (rest.length === 0) return weights.length === node.children.length ? { ...node, weights } : node
    const [at, ...more] = rest
    return { ...node, children: node.children.map((child, i) => (i === at ? edit(child, more) : child)) }
  }
  return { ...blocks, root: edit(blocks.root, path) }
}

export interface Wanted {
  readonly id: string
  readonly home: Home
  readonly quiet?: boolean
  readonly at?: string
}

export function reconcile(blocks: Blocks, wanted: readonly Wanted[]): Blocks {
  const ids = new Set(wanted.map((one) => one.id))
  let next = tabsOf(blocks).reduce((acc, tab) => (ids.has(tab) ? acc : remove(acc, tab)), blocks)
  for (const one of wanted) {
    if (leafWith(next, one.id)) continue
    const term = `term:${one.id.slice(5)}`
    const twin = one.id.startsWith("chat:") ? leafWith(next, term) : undefined
    next = twin
      ? { ...next, root: keepActive(insert(next.root, twin.id, one.id, twin.tabs.indexOf(term)), twin, false) }
      : place(next, one.id, one.at ? { leaf: one.at } : one.home, !one.quiet)
  }
  return next
}
