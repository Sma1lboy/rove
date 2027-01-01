import { createStore, useSelector } from "../store.ts"
import { type Size, drawnRoot } from "./block-layout.ts"
import {
  type BlockNode,
  type Blocks,
  type Leaf,
  activate,
  leafOf,
  leafWith,
  leavesOf,
  mapLeaves,
  newBlocks,
  tabsOf,
} from "./block-model.ts"

const KEY = "rove.web.blocks"
const KEPT = 50

const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage)

function validNode(node: unknown): node is BlockNode {
  if (!node || typeof node !== "object") return false
  const n = node as Record<string, unknown>
  if (n.kind === "leaf")
    return typeof n.id === "string" && Array.isArray(n.tabs) && n.tabs.every((tab) => typeof tab === "string")
  return (
    n.kind === "split" &&
    (n.dir === "row" || n.dir === "col") &&
    Array.isArray(n.children) &&
    Array.isArray(n.weights) &&
    n.children.length === n.weights.length &&
    n.children.length > 1 &&
    n.children.every(validNode)
  )
}

export function parseBlocks(raw: string | null | undefined): Record<string, Blocks> {
  try {
    const saved: unknown = JSON.parse(raw ?? "{}")
    if (!saved || typeof saved !== "object") return {}
    const out: Record<string, Blocks> = {}
    for (const [taskId, value] of Object.entries(saved as Record<string, unknown>)) {
      const one = value as Partial<Blocks> | null
      if (!one || !validNode(one.root) || typeof one.focus !== "string" || typeof one.next !== "number") continue
      const { was, used, ...rest } = one as Blocks
      out[taskId] = { ...rest, ...(validNode(was) ? { was } : {}), ...(Array.isArray(used) ? { used } : {}) }
    }
    return out
  } catch {
    return {}
  }
}

const kept = storage()?.getItem(KEY) ?? null

export const blocksAreNew = kept === null

const all = createStore<Readonly<Record<string, Blocks>>>(parseBlocks(kept))
const FRESH = newBlocks()

const unsaved = new Set<string>()
const known = new Map(Object.entries(all.get()))

const arranged = (one: Blocks): string => JSON.stringify(mapLeaves(one.root, (leaf) => ({ ...leaf, active: null })))

function merged(was: Blocks | undefined, mine: Blocks, theirs: Blocks | undefined): Blocks {
  if (!was || !theirs || arranged(was) !== arranged(mine) || arranged(was) === arranged(theirs)) return mine
  const active = (leaf: Leaf): string | null => {
    const picked = leafOf(mine, leaf.id)?.active
    return picked && leaf.tabs.includes(picked) ? picked : leaf.active
  }
  return {
    ...theirs,
    root: mapLeaves(theirs.root, (leaf) => ({ ...leaf, active: active(leaf) })),
    focus: leafOf(theirs, mine.focus) ? mine.focus : theirs.focus,
  }
}

function save(): void {
  if (unsaved.size === 0) return
  try {
    const saved = parseBlocks(storage()?.getItem(KEY))
    const next = [...unsaved].map((id) => [id, all.get()[id], saved[id]] as const)
    for (const [id, mine, theirs] of next) {
      delete saved[id]
      if (mine) saved[id] = merged(known.get(id), mine, theirs)
    }
    storage()?.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(saved).slice(-KEPT))))
    for (const [id, mine] of next) if (mine) known.set(id, mine)
    unsaved.clear()
  } catch (err) {
    console.warn("[blocks] layout not saved", err)
  }
}

export function startBlocks(): void {
  if (storage()?.getItem(KEY) === null) storage()?.setItem(KEY, "{}")
}

export const flushBlocks = save

export const onBlocksChange = (fn: () => void): (() => void) => all.subscribe(fn)

export function useBlocks(taskId: string): Blocks | undefined {
  return useSelector(all, (kept) => kept[taskId])
}

export const blocksOf = (taskId: string): Blocks => all.get()[taskId] ?? FRESH

export function setBlocks(taskId: string, next: Blocks, persist = true): void {
  if (all.get()[taskId] === next) return
  const { [taskId]: _old, ...rest } = all.get()
  all.set({ ...rest, [taskId]: next })
  unsaved.add(taskId)
  if (persist) save()
}

export function editBlocks(taskId: string, edit: (blocks: Blocks) => Blocks, persist = true): void {
  const was = all.get()[taskId]
  if (!was) return
  const next = edit(was)
  if (next !== was) setBlocks(taskId, next, persist)
}

export function revealTab(taskId: string, tab: string): void {
  editBlocks(taskId, (now) => activate(now, tab, false))
}

export const blockSize = createStore<Size | null>(null)

const visible = (now: Blocks, tab: string): boolean =>
  leavesOf(drawnRoot(now, blockSize.get())).some((one) => one.active === tab)

const sessionTabs = (now: Blocks, tabId: string | undefined, chatOnly: boolean): string[] =>
  tabsOf(now).filter(
    (id) =>
      (id.startsWith("chat:") || (!chatOnly && id.startsWith("term:"))) &&
      (tabId === undefined || id.slice(5) === tabId),
  )

export const pagesInFront = (taskId: string): string[] =>
  leavesOf(blocksOf(taskId).root).flatMap(({ active }) => (active?.startsWith("page:") ? [active.slice(5)] : []))

export function tabShown(taskId: string, tab: string): boolean {
  const now = all.get()[taskId]
  return !!now && visible(now, tab)
}

export const engineIn = (now: Blocks | undefined, tabId?: string): boolean =>
  !!now && sessionTabs(now, tabId, false).some((id) => visible(now, id))

export const engineShown = (taskId: string, tabId?: string): boolean => engineIn(all.get()[taskId], tabId)

export function showSessionTab(taskId: string, o: { readonly tabId?: string; readonly chat?: boolean } = {}): void {
  editBlocks(taskId, (now) => {
    const open = sessionTabs(now, o.tabId, o.chat === true)
    const seen = open.find((id) => visible(now, id))
    if (open.length === 0 || seen) return now
    return activate(now, open.find((id) => leafWith(now, id)?.active === id) ?? (open[0] as string))
  })
}

export function focusedTabs(
  taskId: string,
): { readonly tabs: readonly string[]; readonly active: string | null } | null {
  const now = all.get()[taskId]
  const at = drawn.get(taskId) ?? (now && leafOf(now, now.focus))
  return at ? { tabs: at.tabs, active: at.active } : null
}

const drawn = new Map<string, Leaf>()

export function noteFocused(taskId: string, leaf: Leaf | undefined): void {
  if (leaf) drawn.set(taskId, leaf)
  else drawn.delete(taskId)
}

export const blockBusy = createStore<"drag" | "resize" | null>(null)
