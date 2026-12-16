interface EngineTabLike {
  readonly id: string
  readonly kind: string
  readonly ptyTask?: unknown
}

export function ownEngineTabs<T extends EngineTabLike>(tabs: readonly T[]): T[] {
  return tabs.filter((tab) => tab.kind === "engine" && tab.ptyTask === undefined)
}

export function canonicalEngineTab<T extends EngineTabLike>(tabs: readonly T[]): T | undefined {
  const own = ownEngineTabs(tabs)
  return own.find((tab) => tab.id === "tab-1") ?? own[0]
}
