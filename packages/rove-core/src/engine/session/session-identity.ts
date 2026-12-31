export interface EngineSessionIdentity {
  readonly pinFlag?: string
  readonly unknownSession?: RegExp
  readonly sessionControlFlags?: readonly string[]
  readonly resumeArgv?: (base: readonly string[], sessionId: string) => readonly string[]
  readonly forkArgv?: (base: readonly string[], sourceId: string, newId?: string | null) => readonly string[] | null
}

function hasFlag(argv: readonly string[], flag: string): boolean {
  return argv.some((a) => a === flag || a.startsWith(`${flag}=`))
}

export function controlsOwnSession(identity: EngineSessionIdentity | undefined, argv: readonly string[]): boolean {
  return (identity?.sessionControlFlags ?? []).some((flag) => hasFlag(argv, flag))
}

export function pinSessionArgv(
  identity: EngineSessionIdentity | undefined,
  argv: readonly string[],
  sessionId: string,
): readonly string[] {
  if (!identity?.pinFlag) return argv
  if (controlsOwnSession(identity, argv)) return argv
  return [...argv, identity.pinFlag, sessionId]
}

export function acceptsPinnedSession(identity: EngineSessionIdentity | undefined, argv: readonly string[]): boolean {
  return !!identity?.pinFlag && !controlsOwnSession(identity, argv)
}

export function resumeSessionArgv(
  identity: EngineSessionIdentity | undefined,
  base: readonly string[],
  sessionId: string,
): readonly string[] | null {
  if (!sessionId || !identity?.resumeArgv) return null
  if (controlsOwnSession(identity, base)) return null
  return identity.resumeArgv(base, sessionId)
}

export function pickUnclaimedSessionId(ids: readonly string[], claimed: ReadonlySet<string>): string | null {
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]
    if (id && !claimed.has(id)) return id
  }
  return null
}

export function forkSessionArgvFor(
  identity: EngineSessionIdentity | undefined,
  base: readonly string[],
  sourceId: string,
  newId?: string | null,
): readonly string[] | null {
  if (!sourceId || !identity?.forkArgv) return null
  if (controlsOwnSession(identity, base)) return null
  return identity.forkArgv(base, sourceId, newId)
}

export function acceptsSessionFork(identity: EngineSessionIdentity | undefined): boolean {
  return !!identity?.forkArgv
}
