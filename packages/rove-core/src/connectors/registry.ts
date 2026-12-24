import type {
  ChatConnectOutcome,
  ChatConnector,
  ChatConnectorContext,
  ChatConnectorModule,
  ChatConnectorSettings,
  ChatConnectorStatus,
} from "./chat-connector.ts"
import { type ConnectorHealth, type ConnectorHealthMap, connectorHealthIn } from "./health.ts"

export type ChatConnectorLoader = () => Promise<ChatConnectorModule>

const loaders = new Map<string, ChatConnectorLoader>()

export function registerChatConnector(id: string, load: ChatConnectorLoader): void {
  loaders.set(id, load)
}

export function registerChatConnectors(entries: Readonly<Record<string, ChatConnectorLoader>>): void {
  for (const [id, load] of Object.entries(entries)) {
    if (!loaders.has(id)) loaders.set(id, load)
  }
}

export function hasChatConnector(id: string): boolean {
  return loaders.has(id)
}

export function listChatConnectors(): readonly string[] {
  return [...loaders.keys()]
}

export async function loadChatConnector(id: string): Promise<ChatConnectorModule> {
  const load = loaders.get(id)
  if (!load) throw new Error(`no chat connector "${id}"`)
  return await load()
}

export async function runConnectorCli(id: string, argv: readonly string[]): Promise<void> {
  await (await loadChatConnector(id)).runCli(argv)
}

export async function startChatConnectors(
  ctx: Omit<ChatConnectorContext, "health">,
  healthChanged: (all: ConnectorHealthMap) => void = () => {},
): Promise<readonly ChatConnector[]> {
  const started: ChatConnector[] = []
  const all = new Map<string, ConnectorHealth>()
  const report = (id: string) => (health: ConnectorHealth | null) => {
    if (health) all.set(id, health)
    else all.delete(id)
    healthChanged(Object.fromEntries(all))
  }
  for (const [id, load] of loaders) {
    try {
      const connector = (await load()).createConnector()
      await connector.start({ ...ctx, health: report(id) })
      started.push(connector)
    } catch (err) {
      ctx.log("connector", `${id} did not start: ${err instanceof Error ? err.message : String(err)}`)
      report(id)({ state: "down", fault: "stopping" })
    }
  }
  return started
}

export function chatConnectorStatuses(
  health: ConnectorHealthMap | null,
): Promise<readonly ({ readonly id: string; readonly connectable: boolean } & ChatConnectorStatus)[]> {
  return Promise.all(
    [...loaders].map(async ([id, load]) => {
      const mod = await load()
      const status = mod.status()
      return {
        id,
        connectable: mod.connect !== undefined,
        ...status,
        ...(status.connected ? { health: connectorHealthIn(id, health) } : {}),
      }
    }),
  )
}

export async function disconnectChatConnector(id: string): Promise<boolean> {
  return (await loadChatConnector(id)).disconnect()
}

export async function connectChatConnector(id: string): Promise<ChatConnectOutcome> {
  const mod = await loadChatConnector(id)
  return mod.connect ? await mod.connect() : { ok: false, message: `rove ${id} login` }
}

export async function updateChatConnector(id: string, settings: ChatConnectorSettings): Promise<void> {
  ;(await loadChatConnector(id)).update(settings)
}
