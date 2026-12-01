/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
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

export function registerModsPage(orchestrator: RemoteOrchestrator): () => void {
  const panes = orchestrator.modPanesSignal()
  let shown: boolean | null = null
  const apply = (): void => {
    const next = panes.get().length > 0
    if (next === shown) return
    shown = next
    setPageSource("mods", next ? [MODS_PAGE] : [])
  }
  apply()
  return panes.subscribe(apply)
}
