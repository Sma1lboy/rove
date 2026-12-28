import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import type { BridgeClient } from "../bridge.ts"
import { lastReply, remember } from "../lib/remembered.ts"
import { type Store, createStore } from "../store.ts"

type Listed = { readonly spaces: readonly SpaceInfo[] }
const lists = new WeakMap<BridgeClient, Store<readonly SpaceInfo[] | null>>()

export const knownSpaces = (client: BridgeClient): readonly SpaceInfo[] => lists.get(client)?.get() ?? []

export function spacesOf(client: BridgeClient): Store<readonly SpaceInfo[] | null> {
  const known = lists.get(client)
  if (known) return known
  const store = createStore(lastReply<Listed>(client, "space.list")?.spaces ?? null)
  lists.set(client, store)
  const take = (data: unknown) => {
    const { spaces } = data as Listed
    remember(client, "space.list", undefined, { spaces })
    if (JSON.stringify(spaces) !== JSON.stringify(store.get())) store.set(spaces)
  }
  client.on("spaces", take)
  client.onOpen(() => void client.request<Listed>("space.list").then(take, () => store.set(store.get() ?? [])))
  return store
}
