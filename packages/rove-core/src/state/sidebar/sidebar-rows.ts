export const SIDEBAR_ROWS_KEY = "sidebar.rowStyle"

export const SIDEBAR_ROW_STYLES = ["twoLine", "single"] as const
export type SidebarRowStyle = (typeof SIDEBAR_ROW_STYLES)[number]

export const DEFAULT_SIDEBAR_ROWS: SidebarRowStyle = "twoLine"

export function normalizeSidebarRows(raw: unknown): SidebarRowStyle {
  return SIDEBAR_ROW_STYLES.includes(raw as SidebarRowStyle) ? (raw as SidebarRowStyle) : DEFAULT_SIDEBAR_ROWS
}
