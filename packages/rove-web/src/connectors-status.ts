import { useEffect, useState } from "react"
import type { Probe } from "./connectors-github.ts"
import type { AppModel } from "./model.ts"
import { requestRemembered } from "./remembered.ts"

export const CONNECTORS = ["github", "phone", "chat"] as const
export type ConnectorId = (typeof CONNECTORS)[number]

// null: this daemon has no such connector, or it could not be read; callers leave the row out.
export type ConnectorState = Readonly<Record<ConnectorId, boolean | null>>

export async function readConnectors(model: AppModel): Promise<ConnectorState> {
  const { client } = model
  const [github, phone, chat] = await Promise.all([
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
  ])
  return { github, phone, chat }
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
