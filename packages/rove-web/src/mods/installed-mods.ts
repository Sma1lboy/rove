import type { BridgeClient } from "../bridge.ts"
import { lastReply, remember } from "../lib/remembered.ts"

type ModsReply = { mods?: readonly { id: string; installed: boolean }[] }

export const installedMods = (client: BridgeClient): ReadonlySet<string> =>
  new Set(
    lastReply<ModsReply>(client, "builtinMods.list")
      ?.mods?.filter((mod) => mod.installed)
      .map((mod) => mod.id),
  )

export const modsKnown = (client: BridgeClient): boolean => lastReply(client, "builtinMods.list") !== undefined

export async function fetchInstalledMods(client: BridgeClient): Promise<ReadonlySet<string>> {
  remember(client, "builtinMods.list", undefined, await client.request<ModsReply>("builtinMods.list"))
  return installedMods(client)
}
