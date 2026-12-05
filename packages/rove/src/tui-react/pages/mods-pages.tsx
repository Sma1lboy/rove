/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { modRailRows } from "@sma1lboy/rove-core/lib/mods-core.ts"
import { Suspense, lazy } from "react"
import { type PageComponent, type PageEntry, type PageProps, setPageSource } from "./registry"

const LazyModsPage = lazy(() => import("../component/mods-page").then((m) => ({ default: m.ModsPage })))

const MODS_ORDER = 90
const components = new Map<string, PageComponent>()

function modPage(plugin: string): PageComponent {
  let component = components.get(plugin)
  if (!component) {
    component = (props: PageProps) => (
      <Suspense fallback={null}>
        <LazyModsPage
          orchestrator={props.orchestrator}
          focused={props.focused}
          onClose={props.onClose}
          plugin={plugin}
        />
      </Suspense>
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
