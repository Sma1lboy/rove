import type { BridgeClient } from "../bridge.ts"
import { lastReply, remember } from "../lib/remembered.ts"

type Mods = readonly { id: string; installed: boolean }[]
type ModsReply = { mods?: Mods }
export type WithMods<T> = T & { readonly builtinMods?: Mods }

export const installedMods = (client: BridgeClient): ReadonlySet<string> =>
  new Set(
    lastReply<ModsReply>(client, "builtinMods.list")
      ?.mods?.filter((mod) => mod.installed)
      .map((mod) => mod.id),
  )

export const modsKnown = (client: BridgeClient): boolean => lastReply(client, "builtinMods.list") !== undefined

export function keepInstalledMods(client: BridgeClient, reply: ModsReply): ReadonlySet<string> {
  remember(client, "builtinMods.list", undefined, reply)
  return installedMods(client)
}

export const fetchInstalledMods = async (client: BridgeClient): Promise<ReadonlySet<string>> =>
  keepInstalledMods(client, await client.request<ModsReply>("builtinMods.list"))
