/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { readPluginRows } from "@sma1lboy/rove-client/lib/plugins-core.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { ModsPage } from "../component/mods-page"
import { type PageEntry, type PageProps, setPageSource } from "./registry"

function ModsRailPage(props: PageProps) {
  return <ModsPage orchestrator={props.orchestrator} focused={props.focused} onClose={props.onClose} />
}

export const MODS_PAGE: PageEntry = {
  id: "mods",
  title: () => t("mods.title"),
  order: 90,
  component: ModsRailPage,
}

function modRailPage(plugin: string): (props: PageProps) => ReturnType<typeof ModsPage> {
  return function ModPluginRailPage(props: PageProps) {
    return (
      <ModsPage orchestrator={props.orchestrator} focused={props.focused} onClose={props.onClose} plugin={plugin} />
    )
  }
}

export function registerModsPage(orchestrator: RemoteOrchestrator): () => void {
  const panes = orchestrator.modPanesSignal()
  const apply = (): void => {
    const rows = readPluginRows([]).filter((row) => row.enabled && row.declares?.mod === true)
    const modEntries: PageEntry[] = rows.map((row, i) => ({
      id: `mod:${row.id}`,
      title: () => row.id.split(".").pop() ?? row.id,
      order: 91 + i,
      component: modRailPage(row.id),
      pluginId: row.id,
    }))
    setPageSource("mods", [MODS_PAGE, ...modEntries])
  }
  apply()
  return panes.subscribe(apply)
}
