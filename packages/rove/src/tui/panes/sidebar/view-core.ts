import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { truncateEnd, truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import type { SidebarTone } from "./row-view"

export const SIDEBAR_WIDTH = 24

export function sidebarWidthFor(terminalWidth: number): number {
  return Math.max(SIDEBAR_WIDTH, Math.min(40, Math.floor(terminalWidth / 6)))
}

export const MIN_WORKSPACE_WIDTH = 40

export function resolveSidebarWidth(terminalWidth: number, override: number | null): number {
  if (override == null) return sidebarWidthFor(terminalWidth)
  const max = Math.max(SIDEBAR_WIDTH, terminalWidth - MIN_WORKSPACE_WIDTH)
  return Math.max(SIDEBAR_WIDTH, Math.min(max, Math.round(override)))
}

export const MAIN_BRANCH_POLL_MS = 2_000

export function titleBudgetFor(width: number): number {
  return Math.max(6, width - 5)
}

export function subtitleBudgetFor(width: number): number {
  return Math.max(6, width - 5)
}

export function truncateProjectFilterLabel(opts: {
  readonly label: string
  readonly sectionLabel: string
  readonly width: number
}): string {
  const { label, sectionLabel, width } = opts
  const reservedCells = displayWidth(sectionLabel) + 5
  return truncateEndCells(label, Math.max(0, width - reservedCells), charWidth)
}

export function projectScrollMaxHeightFor(terminalHeight: number, projectRowCount: number): number {
  const cellCap = Math.max(2, Math.min(10, Math.floor(terminalHeight * 0.25)))
  const contentHeight = Math.max(2, projectRowCount * 2)
  return Math.min(cellCap, contentHeight)
}

export function sidebarEmptyStateKey(opts: { readonly searching: boolean; readonly projectFilter: boolean }): string {
  if (opts.searching) return "tasks.empty.noMatchSearch"
  if (opts.projectFilter) return "tasks.empty.noActiveProject"
  return "tasks.empty.noActive"
}

export const BRANCH_LABEL_MAX = 16

export function truncateBranchLabel(branch: string, max = BRANCH_LABEL_MAX): string {
  return truncateEnd(branch, max)
}

export function rowTokenTone(tone: "info" | "success" | "warning" | "error" | "muted"): SidebarTone {
  switch (tone) {
    case "info":
      return "primary"
    case "success":
      return "success"
    case "warning":
      return "warning"
    case "error":
      return "error"
    default:
      return "textMuted"
  }
}

export function toneColor<V>(theme: Record<SidebarTone, V>, tone: SidebarTone): V {
  switch (tone) {
    case "success":
      return theme.success
    case "warning":
      return theme.warning
    case "primary":
      return theme.primary
    case "error":
      return theme.error
    default:
      return theme.textMuted
  }
}

export type SearchKeystroke = {
  readonly defaultPrevented: boolean
  readonly ctrl?: boolean
  readonly meta?: boolean
  readonly option?: boolean
  readonly name?: string
  readonly sequence?: string
}

export function searchQueryKeystroke(query: string, evt: SearchKeystroke): string | null {
  if (evt.defaultPrevented) return null
  if (evt.ctrl || evt.meta || evt.option) return null
  if (evt.name === "backspace") return query.slice(0, -1)
  const seq = evt.sequence
  if (!seq || seq.length !== 1) return null
  const code = seq.charCodeAt(0)
  if (code < 32 || code === 127) return null
  return query + seq
}
