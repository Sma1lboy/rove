import { vendorsWithTurnReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { tau, turnTokens, turnUsd } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import type { AgentTurnRecord } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { VerbContext, VerbSpec } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

const DEFAULT_SINCE_DAYS = 7
const DEFAULT_LIMIT = 200

export interface AgentTurnTotals {
  readonly turns: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheCreationTokens: number
  readonly durationMs: number
  readonly tau: number
  readonly usd: number | null
  readonly unpricedTurns: number
  readonly byModel: Record<string, number>
}

export function summarizeTurns(turns: readonly AgentTurnRecord[]): AgentTurnTotals {
  const byModel: Record<string, number> = {}
  const tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
  let durationMs = 0
  let usd = 0
  let unpricedTurns = 0
  for (const turn of turns) {
    const counts = turnTokens(turn.usage)
    tokens.input += counts.input
    tokens.cacheRead += counts.cacheRead
    tokens.cacheWrite += counts.cacheWrite
    tokens.output += counts.output
    const cost = turnUsd(turn)
    if (cost === null) unpricedTurns++
    else usd += cost
    durationMs += Math.max(0, turn.endedAt - turn.startedAt)
    const model = turn.model ?? "unknown"
    byModel[model] = (byModel[model] ?? 0) + 1
  }
  return {
    turns: turns.length,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    cacheReadTokens: tokens.cacheRead,
    cacheCreationTokens: tokens.cacheWrite,
    durationMs,
    tau: tau(tokens),
    usd: usd > 0 || unpricedTurns === 0 ? usd : null,
    unpricedTurns,
    byModel,
  }
}

async function agentTurns(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.str("task-id")
  const repoPath = ctx.args.path("repo")
  const repo = repoPath ? await ctx.runtime.resolveRepoRoot(repoPath) : undefined
  const sinceDays = ctx.args.int("since-days") ?? DEFAULT_SINCE_DAYS
  const since = Date.now() - sinceDays * 24 * 60 * 60 * 1000
  const limit = ctx.args.int("limit") ?? DEFAULT_LIMIT
  const { turns } = await daemon.request<{ turns: AgentTurnRecord[] }>("agentTurn.list", {
    ...(taskId ? { taskId } : {}),
    ...(repo ? { repoRoot: repo } : {}),
    since,
    limit,
  })
  return {
    since: new Date(since).toISOString(),
    totals: summarizeTurns(turns),
    turns: turns.map((turn) => ({ ...turn, usd: turnUsd(turn) })),
  }
}

export const AGENT_TURNS_VERB: VerbSpec = {
  name: "agent-turns",
  brief: "Per-turn agent telemetry, newest first, with totals.",
  group: "read",
  summary: `Per-turn agent telemetry: one record per completed engine turn (task/tab/vendor/model/timings/tokens), newest first, plus totals. usd is an estimate at list prices, null for a model without one; tau is uncached input + 0.2 x cache reads + 4 x output. Engine-produced, daemon-stored; read-only. Engines that report turns: ${vendorsWithTurnReader().join(", ")} — a task on any other engine yields an empty page because that engine has no turn reader, not because it did no work.`,
  flags: [
    { name: "task-id", type: "string", placeholder: "ID", description: "Only this task's turns." },
    {
      name: "repo",
      type: "string",
      placeholder: "PATH",
      description: "Only turns of tasks in this repo. Relative paths resolve against $PWD.",
    },
    {
      name: "since-days",
      type: "int",
      default: String(DEFAULT_SINCE_DAYS),
      placeholder: "N",
      description: "Look-back window in days.",
    },
    {
      name: "limit",
      type: "int",
      default: String(DEFAULT_LIMIT),
      placeholder: "N",
      description: "Max turns returned.",
    },
  ],
  handler: agentTurns,
}
