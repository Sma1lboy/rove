export interface AliasRef {
  readonly taskId: string
  readonly tabId: string
}

export interface AliasTask {
  readonly id: string
  readonly ptyAlias?: AliasRef | null
  readonly deletion?: unknown
}

export interface TeardownScope {
  readonly spare: readonly string[]
  readonly also: readonly string[]
}

export const aliasKey = (alias: AliasRef): string => `${alias.taskId}::${alias.tabId}`

export function isUnderKey(key: string, base: string): boolean {
  return key === base || key.startsWith(`${base}::`)
}

export function aliasedKeys(tasks: readonly AliasTask[]): string[] {
  return tasks.flatMap((task) => (task.ptyAlias ? [aliasKey(task.ptyAlias)] : []))
}

export function teardownScope(
  tasks: readonly AliasTask[],
  taskId: string,
  leaving: ReadonlySet<string>,
): TeardownScope {
  const spare = tasks
    .filter((t) => t.ptyAlias?.taskId === taskId && !leaving.has(t.id) && !t.deletion)
    .map((t) => aliasKey(t.ptyAlias as AliasRef))
  const own = tasks.find((t) => t.id === taskId)?.ptyAlias
  return { spare, also: own && own.taskId !== taskId ? [aliasKey(own)] : [] }
}

export interface PtyScope {
  readonly alias?: AliasRef
  readonly claimed?: readonly string[]
}

export function ptyScopeFor(tasks: readonly AliasTask[], taskId: string): PtyScope {
  const alias = tasks.find((t) => t.id === taskId)?.ptyAlias
  return { ...(alias ? { alias } : {}), claimed: aliasedKeys(tasks) }
}

export function unclaimedSessions<T extends { readonly key: string }>(
  sessions: readonly T[],
  scope: PtyScope | undefined,
): T[] {
  const own = scope?.alias ? aliasKey(scope.alias) : undefined
  const foreign = (scope?.claimed ?? []).filter((base) => base !== own)
  return sessions.filter((s) => !foreign.some((base) => isUnderKey(s.key, base)))
}

export function hostedKeyFor(taskId: string, tabId: string, scope: PtyScope | undefined): string | null {
  if (scope?.alias && scope.alias.tabId === tabId) return aliasKey(scope.alias)
  const key = `${taskId}::${tabId}`
  return unclaimedSessions([{ key }], scope).length > 0 ? key : null
}
