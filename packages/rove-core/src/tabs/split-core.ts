export interface SplitLeaf<T> {
  readonly kind: "leaf"
  readonly id: string
  readonly content: T
  readonly title?: string | null
}

export interface SplitGroup<T> {
  readonly kind: "group"
  readonly orientation: "row" | "column"
  readonly children: readonly SplitNode<T>[]
}

export type SplitNode<T> = SplitLeaf<T> | SplitGroup<T>

export interface SplitState<T> {
  readonly root: SplitNode<T>
  readonly activeLeafId: string
  readonly nextOrdinal: number
}

export const MAX_SPLIT_DEPTH = 4

export const MIN_PANE_COLS = 20
export const MIN_PANE_ROWS = 6

function depth<T>(node: SplitNode<T>): number {
  return node.kind === "leaf" ? 0 : 1 + Math.max(...node.children.map(depth))
}

function siblingCount<T>(root: SplitNode<T>, id: string, orientation: "row" | "column"): number {
  const find = (node: SplitNode<T>): number | null => {
    if (node.kind === "leaf") return null
    if (node.orientation === orientation && node.children.some((c) => c.kind === "leaf" && c.id === id)) {
      return node.children.length
    }
    for (const child of node.children) {
      const n = find(child)
      if (n !== null) return n
    }
    return null
  }
  return find(root) ?? 1
}

export function splitFits<T>(
  state: SplitState<T>,
  orientation: "row" | "column",
  activeSize: { cols: number; rows: number },
): boolean {
  const extent = orientation === "row" ? activeSize.cols : activeSize.rows
  const min = orientation === "row" ? MIN_PANE_COLS : MIN_PANE_ROWS
  const n = siblingCount(state.root, state.activeLeafId, orientation)
  return Math.floor((extent * n) / (n + 1)) - 1 >= min
}

export function initialSplit<T>(content: T): SplitState<T> {
  return { root: { kind: "leaf", id: "leaf-1", content }, activeLeafId: "leaf-1", nextOrdinal: 2 }
}

export function leaves<T>(node: SplitNode<T>): readonly SplitLeaf<T>[] {
  return node.kind === "leaf" ? [node] : node.children.flatMap(leaves)
}

export function splitActive<T>(
  state: SplitState<T>,
  orientation: "row" | "column",
  content: T,
  activeSize?: { cols: number; rows: number } | null,
): SplitState<T> {
  if (activeSize && !splitFits(state, orientation, activeSize)) return state
  const leaf: SplitLeaf<T> = { kind: "leaf", id: `leaf-${state.nextOrdinal}`, content }
  const insert = (node: SplitNode<T>): SplitNode<T> => {
    if (node.kind === "leaf") {
      if (node.id !== state.activeLeafId) return node
      return { kind: "group", orientation, children: [node, leaf] }
    }
    if (node.orientation === orientation) {
      const i = node.children.findIndex((c) => c.kind === "leaf" && c.id === state.activeLeafId)
      if (i >= 0) {
        const children = [...node.children.slice(0, i + 1), leaf, ...node.children.slice(i + 1)]
        return { ...node, children }
      }
    }
    return { ...node, children: node.children.map(insert) }
  }
  const root = insert(state.root)
  if (!activeSize && depth(root) > MAX_SPLIT_DEPTH) return state
  return { root, activeLeafId: leaf.id, nextOrdinal: state.nextOrdinal + 1 }
}

export function removeLeaf<T>(state: SplitState<T>, id: string): SplitState<T> | null {
  const all = leaves(state.root)
  if (all.length <= 1) return null
  const prune = (node: SplitNode<T>): SplitNode<T> | null => {
    if (node.kind === "leaf") return node.id === id ? null : node
    const children = node.children.map(prune).filter((c): c is SplitNode<T> => c !== null)
    if (children.length === 0) return null
    if (children.length === 1) return children[0]
    return { ...node, children }
  }
  const root = prune(state.root)
  if (root === null) return null
  if (leaves(root).length === all.length) return state
  const order = all.map((l) => l.id)
  const removedIdx = order.indexOf(id)
  const fallback = order[removedIdx > 0 ? removedIdx - 1 : removedIdx + 1]
  const activeLeafId = state.activeLeafId === id ? fallback : state.activeLeafId
  return { ...state, root, activeLeafId }
}

export function renameLeaf<T>(state: SplitState<T>, id: string, title: string): SplitState<T> {
  const trimmed = title.trim()
  const next = trimmed.length > 0 ? trimmed : null
  const walk = (node: SplitNode<T>): SplitNode<T> =>
    node.kind === "leaf"
      ? node.id === id
        ? { ...node, title: next }
        : node
      : { ...node, children: node.children.map(walk) }
  if (!leaves(state.root).some((l) => l.id === id)) return state
  return { ...state, root: walk(state.root) }
}

export function cycleLeaf<T>(state: SplitState<T>, delta: 1 | -1): SplitState<T> {
  const order = leaves(state.root).map((l) => l.id)
  if (order.length <= 1) return state
  const i = order.indexOf(state.activeLeafId)
  const next = order[(i + delta + order.length) % order.length]
  return { ...state, activeLeafId: next }
}

export function focusLeaf<T>(state: SplitState<T>, id: string): SplitState<T> {
  if (!leaves(state.root).some((l) => l.id === id)) return state
  return state.activeLeafId === id ? state : { ...state, activeLeafId: id }
}

export type PersistedSplit = SplitState<readonly string[] | null>

export function hasEngineLeaf(tree: PersistedSplit | null | undefined): boolean {
  return !tree || leaves(tree.root).some((l) => l.id === "leaf-1")
}

export function isTabSplit(tree: PersistedSplit | null | undefined): boolean {
  return tree ? leaves(tree.root).length > 1 : false
}

export function collapseSplit(next: PersistedSplit): PersistedSplit | null {
  const ls = leaves(next.root)
  return ls.length === 1 && ls[0]?.id === "leaf-1" ? null : next
}

export function splitLeafPtyKey(tabKey: string, leafId: string): string {
  return leafId === "leaf-1" ? tabKey : `${tabKey}::${leafId}`
}
