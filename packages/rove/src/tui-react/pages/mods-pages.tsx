/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { modRailRows } from "@sma1lboy/rove-core/lib/mods-core.ts"
import { ModsPage } from "../component/mods-page"
import { type PageComponent, type PageEntry, type PageProps, setPageSource } from "./registry"

const MODS_ORDER = 90
const components = new Map<string, PageComponent>()

function modPage(plugin: string): PageComponent {
  let component = components.get(plugin)
  if (!component) {
    component = (props: PageProps) => (
      <ModsPage orchestrator={props.orchestrator} focused={props.focused} onClose={props.onClose} plugin={plugin} />
    )
    components.set(plugin, component)
  }
  return component
}

export function registerModsPage(orchestrator: RemoteOrchestrator): () => void {
  const panes = orchestrator.modPanesSignal()
  let shown = ""
  const apply = (): void => {
    const rows = modRailRows(panes.get())
    const next = JSON.stringify(rows)
    if (next === shown) return
    shown = next
    setPageSource(
      "mods",
      rows.map(
        (row, i): PageEntry => ({
          id: `mod:${row.plugin}`,
          title: () => row.name,
          order: MODS_ORDER + i,
          component: modPage(row.plugin),
          pluginId: row.plugin,
        }),
      ),
    )
  }
  apply()
  return panes.subscribe(apply)
}
