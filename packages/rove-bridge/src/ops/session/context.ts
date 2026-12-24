import { realpathSync } from "node:fs"
import { extname } from "node:path"
import { detectWorktreeOpener, openWorktree } from "@sma1lboy/rove-core/worktree/worktree-opener.ts"
import type { EngineContextCost, EngineContextUsage } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { type UsageStore, usageStore } from "../../feeds/usage-store.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optText, tabId, taskId } from "../args.ts"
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
  readonly estimated?: true
  readonly costs?: readonly EngineContextCost[]
  readonly mcpMissing?: true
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
  return {
    percent: window ? share(used) : null,
    used,
    window,
    rows,
    approximate: ctx.approximate === true,
    ...(ctx.partsEstimated ? { estimated: true } : {}),
    ...(ctx.costs?.length ? { costs: ctx.costs } : {}),
    ...(ctx.mcpMissing ? { mcpMissing: true } : {}),
  }
}

const EDITABLE = new Set([".md", ".mdc", ".toml", ".json"])

export interface ContextFileDeps {
  readonly canonical: (path: string) => string
  readonly open: (path: string) => string | null
}

const realFiles: ContextFileDeps = {
  canonical: realpathSync,
  open(path) {
    const opener = detectWorktreeOpener()
    return opener && openWorktree(path, opener) ? opener.label : null
  },
}

export function createContextOps(usage: UsageStore, files: ContextFileDeps = realFiles): OpTable {
  return {
    "context.usage": {
      kind: "read",
      destructive: false,
      wraps:
        "daemon RPC `engine.contextUsage` (the engine history reader's reading; `probe` first asks the engine for its own breakdown, MCP servers included only with `details`; with `background` it answers at once and `probing` says that breakdown is not in yet), else the usage store's `usage.context` entry",
      async run(args, ctx) {
        const taskId = optText(args, "taskId", 64)
        const tabId = optText(args, "tabId", 32)
        if (!taskId || !tabId) return { meter: null }
        const fresh = await ctx.api
          .rpc<{ usage: EngineContextUsage | null; probing?: true }>("engine.contextUsage", {
            taskId,
            tabId,
            probe: args.probe === true,
            ...(args.details === true ? { details: true } : {}),
            ...(args.background === true ? { background: true } : {}),
          })
          .catch(() => null)
        const meter = contextMeter(fresh?.usage ?? usage.context(`${taskId}::${tabId}`))
        return { meter, ...(fresh?.probing ? { probing: true } : {}) }
      },
    },
    "context.openFile": {
      kind: "write",
      destructive: false,
      wraps:
        "helpers detectWorktreeOpener + openWorktree on one file the conversation's own `engine.contextUsage` costs name (rule file, skill, MCP config); any other path is refused",
      async run(args, { api }) {
        const id = taskId(args)
        const path = optText(args, "path", 1000)
        if (api.machineOf?.(id)) throw new BridgeError("BAD_ARGS", "that file is on another machine")
        const { usage: reading } = await api.rpc<{ usage: EngineContextUsage | null }>("engine.contextUsage", {
          taskId: id,
          tabId: tabId(args),
        })
        if (!reading?.costs) throw new BridgeError("STALE_READING", "no current breakdown for this conversation")
        const named = reading.costs.flatMap((cost) => [cost, ...(cost.items ?? [])])
        if (!path || !named.some((item) => item.path === path)) {
          throw new BridgeError("BAD_ARGS", "path is not one of this conversation's context files")
        }
        let real: string
        try {
          real = files.canonical(path)
        } catch {
          throw new BridgeError("NOT_FOUND", `${path} does not exist`)
        }
        if (!EDITABLE.has(extname(real).toLowerCase())) throw new BridgeError("NOT_OPENABLE", "not a text file")
        const label = files.open(real)
        if (!label) throw new BridgeError("NOT_OPENABLE", "no editor found on this computer")
        return { label }
      },
    },
  }
}

export const contextOps: OpTable = createContextOps(usageStore)
