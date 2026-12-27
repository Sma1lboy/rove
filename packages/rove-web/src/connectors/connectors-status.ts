import { useEffect, useState } from "react"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import type { SandboxStatus } from "../settings/settings-sandbox-connector.tsx"
import { createStore, useStore } from "../store.ts"
import type { Probe } from "./connectors-github.ts"

export const CONNECTORS = ["github", "phone", "chat", "e2b", "daytona"] as const
export type ConnectorId = (typeof CONNECTORS)[number]

export type ConnectorState = Readonly<Record<ConnectorId, boolean | null>>

export async function readConnectors(model: AppModel): Promise<ConnectorState> {
  const { client } = model
  const [github, phone, chat, e2b, daytona] = await Promise.all([
    requestRemembered<Probe>(client, "github.status", {}).then(
      (probe) => (probe.status ? probe.status.account !== null : null),
      () => null,
    ),
    requestRemembered<{ phones: readonly unknown[] }>(client, "phone.list").then(
      (reply) => reply.phones.length > 0,
      () => null,
    ),
    requestRemembered<{ connectors: readonly { connected: boolean }[] }>(client, "connectors.chat").then(
      (reply) => (reply.connectors.length > 0 ? reply.connectors.some((row) => row.connected) : null),
      () => null,
    ),
    requestRemembered<SandboxStatus>(client, "e2b.status").then(
      (reply) => Boolean(reply.key),
      () => null,
    ),
    requestRemembered<SandboxStatus>(client, "daytona.status").then(
      (reply) => Boolean(reply.key),
      () => null,
    ),
  ])
  return { github, phone, chat, e2b, daytona }
}

export const connectorsChanged = createStore(0)

export function useConnectors(model: AppModel, refresh: unknown): ConnectorState | null {
  const [state, setState] = useState<ConnectorState | null>(null)
  const changed = useStore(connectorsChanged)
  const open = useStore(model.client.conn).state === "open"
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh and changed are re-read triggers
  useEffect(() => {
    if (!open) return
    let live = true
    void readConnectors(model).then((next) => live && setState(next))
    return () => {
      live = false
    }
  }, [model, refresh, changed, open])
  return state
}
