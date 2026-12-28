import type { VendorId } from "../contracts/contracts.ts"
import type { ProgramStatus } from "../pty/osc-signals.ts"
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
  readonly offset: number
  readonly status?: ProgramStatus["state"]
  readonly seenAt: number
  readonly lastActiveAt: number
}

export interface IdleEvictDeps {
  readonly config: () => IdleEvictConfig | null
  readonly heldBy: (engine: LiveEngine) => string | null
  readonly busyInside: (engine: LiveEngine) => Promise<string | null>
  readonly evict: (
    engine: LiveEngine & { readonly generation: string },
  ) => Promise<{ readonly evicted: boolean; readonly reason?: string }>
  readonly log: (event: string, message: string) => void
}

export const SETTLE_MS = 60_000
export const RECHECK_MS = 10 * 60_000
export const CHECKS_PER_PASS = 4

const hasGeneration = (engine: LiveEngine): engine is LiveEngine & { readonly generation: string } =>
  engine.generation !== undefined

export function createIdleEvictor(deps: IdleEvictDeps): (engines: readonly LiveEngine[], now: number) => Promise<void> {
  const refused = new Map<string, { readonly generation: string; readonly reason: string; readonly until: number }>()
  let reportedAt = Number.NEGATIVE_INFINITY

  const refusal = async (engine: LiveEngine & { readonly generation: string }): Promise<string | null> => {
    const reason = (await deps.busyInside(engine)) ?? deps.heldBy(engine)
    if (reason) return reason
    const result = await deps.evict(engine)
    return result.evicted ? null : (result.reason ?? "refused")
  }

  return async (engines, now) => {
    const config = deps.config()
    if (!config) return
    const live = new Set(engines.map((engine) => engine.key))
    for (const key of refused.keys()) if (!live.has(key)) refused.delete(key)
    let excess = engines.length - config.limit
    if (excess <= 0) return

    const kept = new Map<string, number>()
    const keep = (reason: string) => kept.set(reason, (kept.get(reason) ?? 0) + 1)
    let checks = CHECKS_PER_PASS
    for (const engine of [...engines].sort((a, b) => a.lastActiveAt - b.lastActiveAt)) {
      if (excess <= 0) return
      const held = deps.heldBy(engine)
      if (held) {
        keep(held)
        continue
      }
      if (
        !hasGeneration(engine) ||
        now - engine.lastActiveAt < config.cooldownMs ||
        now - engine.seenAt < Math.min(SETTLE_MS, config.cooldownMs)
      ) {
        keep("used recently")
        continue
      }
      const before = refused.get(engine.key)
      if (before?.generation === engine.generation && before.until > now) {
        keep(before.reason)
        continue
      }
      if (checks-- <= 0) {
        keep("not checked yet")
        continue
      }
      const reason = await refusal(engine).catch((err) => `check failed: ${String(err)}`)
      if (reason) {
        refused.set(engine.key, { generation: engine.generation, reason, until: now + RECHECK_MS })
        keep(reason)
        continue
      }
      excess--
      const quietMin = Math.round((now - engine.lastActiveAt) / 60_000)
      deps.log(
        "idle-evict",
        `froze and stopped ${engine.key} (${engines.length} live > ${config.limit}, quiet ${quietMin}m)`,
      )
    }
    if (excess <= 0 || now - reportedAt < RECHECK_MS) return
    reportedAt = now
    const why = [...kept].map(([reason, count]) => `${count} ${reason}`).join(", ")
    deps.log("idle-evict", `${excess} over the limit of ${config.limit}; kept: ${why}`)
  }
}
