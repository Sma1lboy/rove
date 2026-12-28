import type { RowChanges } from "rove-bridge/protocol"
import {
  type BrowserColumn,
  blankBrowser,
  jumpInTab,
  openFileTab,
  openUrl,
  rereadFileTab,
} from "../browser/browser-tabs.ts"
import { fileAddress } from "../browser/browser-url.ts"
import { type FilePlace, jumpTo } from "../browser/file-jump.ts"

export const PANEL_KINDS = ["bot", "quota", "files", "diff", "chat", "browser"] as const
export type PanelKind = (typeof PANEL_KINDS)[number]

export type DiffScope = "working" | "branch" | "task" | "turn"

export type Column =
  | { readonly kind: "files" | "chat" | "quota" | "bot" }
  | {
      readonly kind: "diff"
      readonly path: string
      readonly scope: DiffScope
      readonly auto?: true
      readonly at?: number
    }
  | BrowserColumn

export interface TaskPanel {
  readonly columns: readonly Column[]
  readonly weights: Readonly<Partial<Record<PanelKind, number>>>
  readonly width?: number
}

export const COLUMN_MIN_PX = 220
export const COLUMN_NARROW_MIN_PX = 200
export const COLUMN_WIDE_MIN_PX = 250
const WEIGHT_TOTAL = 1000
const WIDE_KINDS: ReadonlySet<PanelKind> = new Set(["bot", "diff", "browser"])

export function columnMinPx(kind: PanelKind): number {
  return WIDE_KINDS.has(kind) ? COLUMN_WIDE_MIN_PX : COLUMN_NARROW_MIN_PX
}

export function columnTracks(columns: readonly Column[], shares: readonly number[], narrow: boolean): string {
  if (narrow || columns.length <= 1) {
    return shares.map((share, i) => `${i > 0 ? "var(--divider) " : ""}minmax(0, ${share}fr)`).join(" ")
  }
  return shares
    .map((share, i) => {
      const col = columns[i]
      const min = col ? `min(100%, ${columnMinPx(col.kind)}px)` : "0"
      return `${i > 0 ? "var(--divider) " : ""}minmax(${min}, ${share}fr)`
    })
    .join(" ")
}

export function newPanel(): TaskPanel {
  return { columns: [{ kind: "files" }], weights: {} }
}

export function columnOf(panel: TaskPanel, kind: PanelKind): Column | undefined {
  return panel.columns.find((col) => col.kind === kind)
}

export function diffName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1)
}

function replaceColumn(panel: TaskPanel, col: Column): TaskPanel {
  return { ...panel, columns: panel.columns.map((c) => (c.kind === col.kind ? col : c)) }
}

export function inKindOrder(columns: readonly Column[]): Column[] {
  return [...columns].sort((a, b) => PANEL_KINDS.indexOf(a.kind) - PANEL_KINDS.indexOf(b.kind))
}

function addColumn(panel: TaskPanel, col: Column): TaskPanel {
  return { ...panel, columns: inKindOrder([...panel.columns, col]) }
}

export function showKind(panel: TaskPanel, kind: PanelKind): TaskPanel {
  if (columnOf(panel, kind)) return panel
  const col: Column =
    kind === "diff" ? { kind, path: ".", scope: "working", auto: true } : kind === "browser" ? blankBrowser() : { kind }
  return addColumn(panel, col)
}

export function showFile(panel: TaskPanel, path: string, at?: number, place?: FilePlace): TaskPanel {
  const jump = place && jumpTo(place)
  const open = columnOf(panel, "browser")
  if (open?.kind !== "browser") return addColumn(panel, openFileTab(blankBrowser(), fileAddress(path), at, jump))
  const next = openFileTab(open, fileAddress(path), at, jump)
  return next === open ? panel : replaceColumn(panel, next)
}

export function rereadFile(panel: TaskPanel, path: string, at: number): TaskPanel {
  return editBrowser(panel, (col) => rereadFileTab(col, fileAddress(path), at))
}

export type DiffColumn = Extract<Column, { kind: "diff" }>

export function restoreDiff(panel: TaskPanel, col: DiffColumn): TaskPanel {
  const open = columnOf(panel, "diff")
  if (open?.kind !== "diff") return addColumn(panel, col)
  const { auto, ...rest } = col
  const next: DiffColumn = auto && !open.auto && open.scope === col.scope ? rest : col
  const same = open.path === next.path && open.scope === next.scope && open.auto === next.auto && open.at === next.at
  return same ? panel : replaceColumn(panel, next)
}

export function showDiff(panel: TaskPanel, path: string, scope: DiffScope, at?: number): TaskPanel {
  const open = columnOf(panel, "diff")
  const same = open?.kind === "diff" && !open.auto && open.path === path && open.scope === scope
  if (same && (at === undefined || open.at === at)) return panel
  return restoreDiff(panel, { kind: "diff", path, scope, ...(at === undefined ? {} : { at }) })
}

export function autoScope(changes: RowChanges | undefined, was: DiffScope): DiffScope {
  if (was === "task" || !changes || "unreadable" in changes) return was
  return changes.added + changes.deleted === 0 && (changes.ahead ?? 0) > 0 ? "task" : was
}

export function showBrowser(
  panel: TaskPanel,
  url: string,
  opts?: { readonly newTab?: boolean; readonly reuseSameOrigin?: boolean; readonly place?: FilePlace },
): TaskPanel {
  const open = columnOf(panel, "browser")
  const shown = openUrl(open?.kind === "browser" ? open : blankBrowser(), url, opts)
  const next = opts?.place ? jumpInTab(shown, url, jumpTo(opts.place)) : shown
  return open?.kind === "browser" ? replaceColumn(panel, next) : addColumn(panel, next)
}

export function restoreBrowser(panel: TaskPanel, browser: BrowserColumn): TaskPanel {
  return columnOf(panel, "browser") ? replaceColumn(panel, browser) : addColumn(panel, browser)
}

export function closeColumn(panel: TaskPanel, kind: PanelKind): TaskPanel {
  if (!columnOf(panel, kind)) return panel
  const { [kind]: _gone, ...weights } = panel.weights
  return { ...panel, columns: panel.columns.filter((col) => col.kind !== kind), weights }
}

export function editBrowser(panel: TaskPanel, edit: (col: BrowserColumn) => BrowserColumn | null): TaskPanel {
  const open = columnOf(panel, "browser")
  if (open?.kind !== "browser") return panel
  const next = edit(open)
  if (next === open) return panel
  return next ? replaceColumn(panel, next) : closeColumn(panel, "browser")
}

export function launch(panel: TaskPanel, visible: boolean, kind: PanelKind): { panel: TaskPanel; open: boolean } {
  if (!visible) {
    const own = panel.columns.filter((col) => col.kind === kind)
    return { panel: showKind({ ...panel, columns: own }, kind), open: true }
  }
  if (columnOf(panel, kind)) {
    const next = closeColumn(panel, kind)
    return { panel: next, open: next.columns.length > 0 }
  }
  return { panel: showKind(panel, kind), open: true }
}

export function columnWeights(panel: TaskPanel): number[] {
  const given = panel.columns.flatMap((col) => {
    const w = panel.weights[col.kind]
    return w !== undefined && w > 0 ? [w] : []
  })
  const mean = given.length > 0 ? given.reduce((a, b) => a + b, 0) / given.length : 1
  const raw = panel.columns.map((col) => panel.weights[col.kind] || mean * (WIDE_KINDS.has(col.kind) ? 2 : 1))
  const sum = raw.reduce((a, b) => a + b, 0)
  return raw.map((w) => (w / sum) * WEIGHT_TOTAL)
}

export function setWidths(
  panel: TaskPanel,
  widths: readonly number[],
  kinds: readonly PanelKind[] = panel.columns.map((col) => col.kind),
): TaskPanel {
  const total = widths.reduce((a, b) => a + b, 0)
  if (widths.length !== kinds.length || !(total > 0)) return panel
  const weights = Object.fromEntries(
    kinds.map((kind, i) => [kind, Math.round(((widths[i] as number) / total) * 1000) / 1000]),
  )
  const same = kinds.every((kind) => Math.abs((panel.weights[kind] ?? 0) - (weights[kind] ?? 0)) < 0.001)
  return same ? panel : { ...panel, weights }
}

export function resetWidths(panel: TaskPanel): TaskPanel {
  return Object.keys(panel.weights).length === 0 ? panel : { ...panel, weights: {} }
}

export function setPanelWidth(panel: TaskPanel, px: number | null): TaskPanel {
  if ((panel.width ?? null) === px) return panel
  const { width: _old, ...rest } = panel
  return px === null ? rest : { ...rest, width: px }
}

export function moveDivider(widths: readonly number[], index: number, delta: number, min: number): number[] {
  const left = widths[index]
  const right = widths[index + 1]
  if (left === undefined || right === undefined) return [...widths]
  const pair = left + right
  const floor = Math.min(min, pair / 2)
  const next = Math.max(floor, Math.min(pair - floor, left + delta))
  return widths.map((w, i) => (i === index ? next : i === index + 1 ? pair - next : w))
}
