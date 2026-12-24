export interface EngineContextCostItem {
  readonly name: string
  readonly tokens: number
  readonly path?: string
}

export interface EngineContextCost extends EngineContextCostItem {
  readonly kind: "file" | "mcp" | "skills" | "agents"
  readonly count?: number
  readonly items?: readonly EngineContextCostItem[]
}

export interface EngineContextUsage {
  readonly contextTokens: number
  readonly contextWindowTokens?: number
  readonly approximate?: boolean
  readonly parts?: readonly {
    readonly key: string
    readonly tokens: number
    readonly label?: string
    readonly items?: readonly { readonly name: string; readonly tokens: number }[]
    readonly itemCount?: number
    readonly deferred?: true
  }[]
  readonly partsEstimated?: boolean
  readonly costs?: readonly EngineContextCost[]
  readonly mcpMissing?: true
}
