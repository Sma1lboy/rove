export interface EngineContextUsage {
  readonly contextTokens: number
  readonly contextWindowTokens?: number
  readonly approximate?: boolean
  readonly inputTokens?: number
  readonly outputTokens?: number
  readonly cacheReadTokens?: number
  readonly cacheCreationTokens?: number
  readonly parts?: readonly {
    readonly key: string
    readonly tokens: number
    readonly label?: string
    readonly items?: readonly { readonly name: string; readonly tokens: number }[]
    readonly itemCount?: number
    readonly deferred?: true
  }[]
}
