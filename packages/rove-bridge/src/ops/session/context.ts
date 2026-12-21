import type { EngineContextUsage } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { type UsageStore, usageStore } from "../../feeds/usage-store.ts"
import { optText } from "../args.ts"
import type { OpTable } from "../types.ts"

export interface ContextRow {
  readonly key: string
  readonly tokens: number
  readonly share?: number
  readonly label?: string
  readonly items?: readonly { readonly name: string; readonly tokens: number }[]
  readonly itemCount?: number
  readonly deferred?: true
}

export interface ContextMeter {
  readonly percent: number | null
  readonly used: number
  readonly window: number | null
  readonly rows: readonly ContextRow[]
  readonly approximate: boolean
}

function contextMeter(ctx: EngineContextUsage | null): ContextMeter | null {
  if (!ctx || ctx.contextTokens <= 0) return null
  const used = ctx.contextTokens
  const window = ctx.contextWindowTokens ?? null
  const share = (n: number) => Math.min(100, (n / (window ?? used)) * 100)
  const counted = (ctx.parts ?? []).filter((part) => !part.deferred)
  const rows: ContextRow[] = counted.length
    ? counted.map((part) => ({ ...part, share: share(part.tokens) })).sort((a, b) => b.tokens - a.tokens)
    : [{ key: "used", tokens: used, ...(window ? { share: share(used) } : {}) }]
  if (window) rows.push({ key: "free", tokens: Math.max(0, window - used) })
  rows.push(...(ctx.parts ?? []).filter((part) => part.deferred))
  return { percent: window ? share(used) : null, used, window, rows, approximate: ctx.approximate === true }
}

function createContextOps(usage: UsageStore): OpTable {
  return {
    "context.usage": {
      kind: "read",
      destructive: false,
      wraps:
        "daemon RPC `engine.contextUsage` (the engine history reader's reading; `probe` first asks the engine for its own breakdown; with `background` it answers at once and `probing` says that breakdown is not in yet), else the usage store's `usage.context` entry",
      async run(args, ctx) {
        const taskId = optText(args, "taskId", 64)
        const tabId = optText(args, "tabId", 32)
        if (!taskId || !tabId) return { meter: null }
        const fresh = await ctx.api
          .rpc<{ usage: EngineContextUsage | null; probing?: true }>("engine.contextUsage", {
            taskId,
            tabId,
            probe: args.probe === true,
            ...(args.background === true ? { background: true } : {}),
          })
          .catch(() => null)
        const meter = contextMeter(fresh?.usage ?? usage.context(`${taskId}::${tabId}`))
        return { meter, ...(fresh?.probing ? { probing: true } : {}) }
      },
    },
  }
}

export const contextOps: OpTable = createContextOps(usageStore)
