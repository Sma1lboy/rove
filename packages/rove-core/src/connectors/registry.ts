import type {
  ChatConnectOutcome,
  ChatConnector,
  ChatConnectorContext,
  ChatConnectorModule,
  ChatConnectorSettings,
  ChatConnectorStatus,
} from "./chat-connector.ts"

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

export async function startChatConnectors(ctx: ChatConnectorContext): Promise<readonly ChatConnector[]> {
  const started: ChatConnector[] = []
  for (const [id, load] of loaders) {
    try {
      const connector = (await load()).createConnector()
      await connector.start(ctx)
      started.push(connector)
    } catch (err) {
      ctx.log("connector", `${id} did not start: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return started
}

export function chatConnectorStatuses(): Promise<
  readonly ({ readonly id: string; readonly connectable: boolean } & ChatConnectorStatus)[]
> {
  return Promise.all(
    [...loaders].map(async ([id, load]) => {
      const mod = await load()
      return { id, connectable: mod.connect !== undefined, ...mod.status() }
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
