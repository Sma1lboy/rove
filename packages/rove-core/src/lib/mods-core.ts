import type { ModNode, ModPaneView } from "@sma1lboy/rove-daemon/plugins/mod-tree"

export { type ModNode, type ModPaneView, type ModTone, parseModUiPayload } from "@sma1lboy/rove-daemon/plugins/mod-tree"

export interface ModControlRef {
  readonly kind: "button" | "input"
  readonly plugin: string
  readonly pane: string
  readonly key: string
}

export interface ModRailRow {
  readonly plugin: string
  readonly name: string
}

export function modRailRows(panes: readonly ModPaneView[]): ModRailRow[] {
  const rows = new Map<string, ModRailRow>()
  for (const pane of panes) {
    if (!rows.has(pane.plugin)) rows.set(pane.plugin, { plugin: pane.plugin, name: pane.name ?? pane.plugin })
  }
  return [...rows.values()]
}

export function modControls(panes: readonly ModPaneView[]): ModControlRef[] {
  const out: ModControlRef[] = []
  const walk = (node: ModNode, plugin: string, pane: string): void => {
    if (node.type === "button" || node.type === "input") out.push({ kind: node.type, plugin, pane, key: node.key })
    else if (node.type === "box") for (const child of node.children) walk(child, plugin, pane)
  }
  for (const pane of panes) walk(pane.tree, pane.plugin, pane.id)
  return out
}

export function sameModControl(a: ModControlRef | null, b: ModControlRef | null): boolean {
  return a !== null && b !== null && a.plugin === b.plugin && a.pane === b.pane && a.key === b.key
}

export function resolveModCursor(
  controls: readonly ModControlRef[],
  cursor: ModControlRef | null,
): ModControlRef | null {
  return controls.find((c) => sameModControl(c, cursor)) ?? controls[0] ?? null
}

export function moveModCursor(
  controls: readonly ModControlRef[],
  cursor: ModControlRef | null,
  delta: -1 | 1,
): ModControlRef | null {
  if (controls.length === 0) return null
  const at = controls.findIndex((c) => sameModControl(c, cursor))
  if (at < 0) return controls[0] ?? null
  return controls[(at + delta + controls.length) % controls.length] ?? null
}
