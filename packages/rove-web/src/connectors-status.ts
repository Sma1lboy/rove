import { useEffect, useState } from "react"
import type { Probe } from "./connectors-github.ts"
import type { AppModel } from "./model.ts"
import { requestRemembered } from "./remembered.ts"
import type { E2bStatus } from "./settings-e2b-connector.tsx"

export const CONNECTORS = ["github", "phone", "chat", "e2b"] as const
export type ConnectorId = (typeof CONNECTORS)[number]

export type ConnectorState = Readonly<Record<ConnectorId, boolean | null>>

export async function readConnectors(model: AppModel): Promise<ConnectorState> {
  const { client } = model
  const [github, phone, chat, e2b] = await Promise.all([
    requestRemembered<Probe>(client, "github.status", {}).then(
      (probe) => (probe.status ? probe.status.account !== null : null),
      () => null,
    ),
    client.request<{ phones: readonly unknown[] }>("phone.list").then(
      (reply) => reply.phones.length > 0,
      () => null,
    ),
    requestRemembered<{ connectors: readonly { connected: boolean }[] }>(client, "connectors.chat").then(
      (reply) => (reply.connectors.length > 0 ? reply.connectors.some((row) => row.connected) : null),
      () => null,
    ),
    client.request<E2bStatus>("e2b.status").then(
      (reply) => reply.key !== null,
      () => null,
    ),
  ])
  return { github, phone, chat, e2b }
}

export function useConnectors(model: AppModel, refresh: unknown): ConnectorState | null {
  const [state, setState] = useState<ConnectorState | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh is the re-read trigger
  useEffect(() => {
    let live = true
    void readConnectors(model).then((next) => live && setState(next))
    return () => {
      live = false
    }
  }, [model, refresh])
  return state
}
