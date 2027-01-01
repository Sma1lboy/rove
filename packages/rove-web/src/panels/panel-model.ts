import type { RowChanges } from "rove-bridge/protocol"
import {
  type BrowserColumn,
  blankBrowser,
  jumpInTab,
  openFileTab,
  openUrl,
  rereadFileTab,
} from "../browser/browser-tabs.ts"
import { fileAddress, isWebPage, sourceAddress } from "../browser/browser-url.ts"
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
  readonly nextPage?: number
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
    kind === "diff"
      ? { kind, path: ".", scope: "working", auto: true }
      : kind === "browser"
        ? blankBrowser(panel.nextPage)
        : { kind }
  return addColumn(panel, col)
}

export type FileFace = "page" | "code"

export function showFile(
  panel: TaskPanel,
  path: string,
  at?: number,
  place?: FilePlace,
  face: FileFace = place ? "code" : "page",
): TaskPanel {
  const address = face === "code" && isWebPage(path) ? sourceAddress(path) : fileAddress(path)
  const jump = place && jumpTo(place)
  const open = columnOf(panel, "browser")
  if (open?.kind !== "browser") return addColumn(panel, openFileTab(blankBrowser(panel.nextPage), address, at, jump))
  const next = openFileTab(open, address, at, jump)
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
  const shown = openUrl(open?.kind === "browser" ? open : blankBrowser(panel.nextPage), url, opts)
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
