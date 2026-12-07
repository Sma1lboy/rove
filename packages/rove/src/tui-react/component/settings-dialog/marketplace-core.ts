import type { MarketEntry } from "@sma1lboy/rove-client/lib/mod-market.ts"
import type { ModRowView } from "@sma1lboy/rove-client/lib/mods-core.ts"

export interface MarketplaceRowView {
  readonly ref: string
  readonly desc: string
  readonly stars: number | null
  readonly firstParty: boolean
  readonly installedId: string | null
}

export function installedSpecIds(mods: readonly ModRowView[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const mod of mods) {
    if (mod.linked) continue
    map.set(mod.source.toLowerCase(), mod.id)
  }
  return map
}

export function marketplaceRowViews(
  entries: readonly MarketEntry[],
  mods: readonly ModRowView[],
): MarketplaceRowView[] {
  const installed = installedSpecIds(mods)
  return entries.map((entry) => ({
    ref: entry.ref,
    desc: entry.desc,
    stars: entry.stars ?? null,
    firstParty: entry.firstParty === true,
    installedId: installed.get(entry.ref.toLowerCase()) ?? null,
  }))
}
