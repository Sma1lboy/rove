import type { VendorId } from "../contracts/contracts.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { IdleEvictConfig } from "./engine-lifecycle-config.ts"

export function tabResumes(
  runtime: Pick<DaemonRuntimeAdapter, "canResumeEngine">,
  tab: { readonly kind?: unknown; readonly spawned?: unknown; readonly sessionId?: unknown; readonly vendor?: unknown },
  taskVendor: VendorId | undefined,
): boolean {
  if (tab.kind !== "engine" || tab.spawned !== true || typeof tab.sessionId !== "string") return false
  const vendor = typeof tab.vendor === "string" ? (tab.vendor as VendorId) : taskVendor
  return runtime.canResumeEngine?.(vendor) === true
}

export interface LiveEngine {
  readonly key: string
  readonly taskId: string
  readonly tabId: string
  readonly vendor: string
  readonly generation?: string
  readonly lastOutputAt: number
}

export interface EvictGuards {
  readonly isIdle: (taskId: string, tabId: string) => boolean
  readonly hasPendingWork: (taskId: string, tabId: string) => boolean
  readonly isPinned: (taskId: string) => boolean
  readonly canResume: (taskId: string, tabId: string, vendor: string) => boolean
}

export function pickIdleEvictions(
  engines: readonly LiveEngine[],
  guards: EvictGuards,
  config: IdleEvictConfig,
  now: number,
): LiveEngine[] {
  const excess = engines.length - config.limit
  if (excess <= 0) return []
  return engines
    .filter(
      (e) =>
        e.generation !== undefined &&
        now - e.lastOutputAt >= config.cooldownMs &&
        guards.isIdle(e.taskId, e.tabId) &&
        !guards.hasPendingWork(e.taskId, e.tabId) &&
        !guards.isPinned(e.taskId) &&
        guards.canResume(e.taskId, e.tabId, e.vendor),
    )
    .sort((a, b) => a.lastOutputAt - b.lastOutputAt)
    .slice(0, excess)
}

export interface IdleEvictDeps {
  readonly config: () => IdleEvictConfig | null
  readonly guards: EvictGuards
  readonly evict: (key: string, generation: string) => Promise<{ readonly evicted: boolean; readonly reason?: string }>
  readonly log: (event: string, message: string) => void
}

export async function evictIdleEngines(
  engines: readonly LiveEngine[],
  now: number,
  deps: IdleEvictDeps,
): Promise<void> {
  const config = deps.config()
  if (!config) return
  for (const engine of pickIdleEvictions(engines, deps.guards, config, now)) {
    const result = await deps.evict(engine.key, engine.generation as string)
    const quietMin = Math.round((now - engine.lastOutputAt) / 60_000)
    deps.log(
      "idle-evict",
      result.evicted
        ? `froze and stopped ${engine.key} (${engines.length} live > ${config.limit}, quiet ${quietMin}m)`
        : `skipped ${engine.key}: ${result.reason ?? "refused"}`,
    )
  }
}
