export interface ChatConnectorContext {
  readonly socketPath: string
  log(event: string, message: string): void
  keepAliveChanged(): void
}

export interface ChatConnector {
  start(ctx: ChatConnectorContext): Promise<void>
  stop(): void
  keepAlive(): boolean
}

export interface ChatConnectorStatus {
  readonly connected: boolean
  readonly since?: string
  readonly account?: string
  readonly owner?: string
  readonly agentTaskId?: string
  readonly allow?: readonly string[]
  readonly tone?: string
}

export interface ChatConnectorSettings {
  readonly allow?: readonly string[]
  readonly tone?: string
  readonly agent?: { readonly taskId: string; readonly tab?: string } | null
}

export type ChatConnectOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string }

export interface ChatConnectorModule {
  readonly id: string
  createConnector(): ChatConnector
  status(): ChatConnectorStatus
  runCli(argv: readonly string[]): Promise<void>
  disconnect(): boolean
  connect?(): Promise<ChatConnectOutcome>
  update(settings: ChatConnectorSettings): void
}
