/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { modRailRows } from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import { lazyPage } from "../lib/lazy-page"
import { type PageComponent, type PageEntry, type PageProps, setPageSource } from "./registry"

const LazyModsPage = lazyPage(() => import("../component/mods-page").then((m) => m.ModsPage))

const MODS_ORDER = 90
const components = new Map<string, PageComponent>()

function modPage(mod: string): PageComponent {
  let component = components.get(mod)
  if (!component) {
    component = (props: PageProps) => (
      <LazyModsPage orchestrator={props.orchestrator} focused={props.focused} onClose={props.onClose} mod={mod} />
    )
    components.set(mod, component)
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
          id: `mod:${row.mod}`,
          title: () => row.name,
          order: MODS_ORDER + i,
          component: modPage(row.mod),
          modId: row.mod,
        }),
      ),
    )
  }
  apply()
  return panes.subscribe(apply)
}
