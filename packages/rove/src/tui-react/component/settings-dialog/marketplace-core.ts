import type { PluginRowView } from "@sma1lboy/rove-client/lib/plugins-core.ts"
import type { MarketEntry } from "../../../cli/plugin-search"

export interface MarketplaceRowView {
  readonly ref: string
  readonly desc: string
  readonly stars: number | null
  readonly firstParty: boolean
  readonly installedId: string | null
}

export function installedSpecIds(plugins: readonly PluginRowView[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const plugin of plugins) {
    if (plugin.linked) continue
    map.set(plugin.source.toLowerCase().replace(/^sma1lboy\/rove-plugins\//, "sma1lboy/rove-plugins/"), plugin.id)
  }
  return map
}

export function marketplaceRowViews(
  entries: readonly MarketEntry[],
  plugins: readonly PluginRowView[],
): MarketplaceRowView[] {
  const installed = installedSpecIds(plugins)
  return entries.map((entry) => ({
    ref: entry.ref,
    desc: entry.desc,
    stars: entry.stars ?? null,
    firstParty: entry.firstParty === true,
    installedId: installed.get(entry.ref.toLowerCase()) ?? null,
  }))
}
