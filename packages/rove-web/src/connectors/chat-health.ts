import { type ConnectorHealth, connectorHealthText } from "@sma1lboy/rove-core/connectors/health.ts"
import type { BridgeClient } from "../bridge.ts"
import { tTui, useLocale } from "../i18n/index.ts"
import { replyAge, requestRemembered, useLastReply } from "../lib/remembered.ts"

interface ChatRow {
  readonly id: string
  readonly connected: boolean
  readonly health?: ConnectorHealth
}

export function watchChatConnectors(client: BridgeClient): () => void {
  const read = () => void requestRemembered(client, "connectors.chat").catch(() => {})
  const offs = [client.onOpen(read), client.on("connectors", read)]
  return () => {
    for (const off of offs) off()
  }
}

export function chatHealth(row: ChatRow | undefined): { down: boolean; state: string; fix?: string } | null {
  if (!row?.connected || !row.health) return null
  const text = connectorHealthText(row.id, row.health, (key, params) => {
    const [, ...rest] = key.split(".")
    return tTui("connectors", rest.join("."), params)
  })
  return { down: row.health.state === "down", ...text }
}

export function useChatsDown(client: BridgeClient): string | null {
  useLocale()
  const rows = useLastReply<{ connectors: readonly ChatRow[] }>(client, "connectors.chat")?.connectors ?? []
  if (replyAge(client, "connectors.chat") === null) return null
  const fixes = rows.flatMap((row) => {
    const health = chatHealth(row)
    return health?.down ? [`${tTui("connectors", `app.${row.id}`)}: ${health.state}. ${health.fix}`] : []
  })
  return fixes.length > 0 ? fixes.join("\n") : null
}
