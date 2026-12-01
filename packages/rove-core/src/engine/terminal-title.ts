export interface EngineTerminalTitle {
  readonly ownsStatus: boolean
  readonly launchArgs?: readonly string[]
  readonly statusPrefixes?: readonly string[]
  readonly workingPrefixes?: readonly string[]
  readonly attentionPrefixes?: readonly string[]
  readonly sessionIdFromTitle?: (title: string) => string | null
}

export function stripStatusPrefix(title: string, prefixes: readonly string[]): string {
  for (const prefix of [...prefixes].sort((a, b) => b.length - a.length)) {
    if (!title.startsWith(prefix)) continue
    const rest = title.slice(prefix.length).trimStart()
    if (rest.length === 0) return title
    return rest
  }
  return title
}

export function titleTurnHint(config: EngineTerminalTitle | undefined, title: string): "working" | "rest" | null {
  const working = config?.workingPrefixes
  if (config?.ownsStatus !== true || !working || working.length === 0) return null
  const trimmed = title.trim()
  if (trimmed.length === 0) return null
  if (config.attentionPrefixes?.some((prefix) => trimmed.startsWith(prefix))) return null
  return working.some((prefix) => trimmed.startsWith(prefix)) ? "working" : "rest"
}

export function titleSessionId(config: EngineTerminalTitle | undefined, title: string): string | null {
  const trimmed = title.trim()
  if (!trimmed) return null
  return config?.sessionIdFromTitle?.(trimmed) ?? null
}

export function titleIsPlaceholder(config: EngineTerminalTitle | undefined, title: string): boolean {
  return titleSessionId(config, title) !== null
}
