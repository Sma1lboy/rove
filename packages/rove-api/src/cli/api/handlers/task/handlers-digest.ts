import { tau, tokenTotal } from "@sma1lboy/rove-core/usage-stats/prices.ts"
import type {
  Automation,
  AutomationRun,
  AutomationRunStatus,
  TaskOutcome,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { promptlessTasks } from "../../review/list-filter.ts"
import type { VerbContext, VerbSpec } from "../../verbs/types.ts"
import { daemonOf, repoFilter } from "../handler-helpers.ts"

const DEFAULT_SINCE_DAYS = 7

interface TaskDigest {
  readonly total: number
}

interface RoutineDigest {
  readonly runs: number
  readonly byStatus: Partial<Record<AutomationRunStatus, number>>
}

interface Cost {
  readonly tau: number | null
  readonly usd: number | null
}

export interface OutcomeDigest {
  readonly merged: number
  readonly closed: number
  readonly abandoned: number
  readonly avgMerged: Cost
  readonly costPerMerged: Cost
  readonly unmeasured: number
  readonly unpriced: number
}

export interface Digest {
  readonly repo: string | null
  readonly since: string
  readonly tasks: TaskDigest
  readonly routines: RoutineDigest
  readonly outcomes: OutcomeDigest
}

export function buildOutcomes(rows: readonly TaskOutcome[]): OutcomeDigest {
  const count = (result: TaskOutcome["result"]) => rows.filter((row) => row.result === result).length
  const measured = rows.filter((row) => tokenTotal(row.tokens) > 0)
  const priced = measured.flatMap((row) => (row.usd === null ? [] : [{ result: row.result, cost: row.usd }]))
  const weighed = measured.map((row) => ({ result: row.result, cost: tau(row.tokens) }))
  const perMerged = (costs: readonly { result: TaskOutcome["result"]; cost: number }[], all: boolean) => {
    const merged = costs.filter((row) => row.result === "merged")
    if (merged.length === 0) return null
    return (all ? costs : merged).reduce((sum, row) => sum + row.cost, 0) / merged.length
  }
  return {
    merged: count("merged"),
    closed: count("closed"),
    abandoned: count("abandoned"),
    avgMerged: { tau: perMerged(weighed, false), usd: perMerged(priced, false) },
    costPerMerged: { tau: perMerged(weighed, true), usd: perMerged(priced, true) },
    unmeasured: rows.length - measured.length,
    unpriced: rows.length - priced.length,
  }
}

function epochOf(iso: string | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

export function buildDigest(
  repo: string | null,
  sinceMs: number,
  tasks: readonly SerializedTask[],
  runs: readonly AutomationRun[],
  outcomes: readonly TaskOutcome[],
): Digest {
  const byStatus: Partial<Record<AutomationRunStatus, number>> = {}
  for (const run of runs) byStatus[run.status] = (byStatus[run.status] ?? 0) + 1

  return {
    repo,
    since: new Date(sinceMs).toISOString(),
    tasks: { total: tasks.length },
    routines: { runs: runs.length, byStatus },
    outcomes: buildOutcomes(outcomes),
  }
}

async function digest(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args, runtime } = ctx
  const repoFlag = args.path("repo")
  const sinceMs = Date.now() - (args.int("since-days") ?? DEFAULT_SINCE_DAYS) * 86_400_000

  const allTasks = await promptlessTasks(daemon)
  const { automations } = await daemon.request<{ automations: Automation[] }>("automation.list")
  const { outcomes } = await daemon.request<{ outcomes: TaskOutcome[] }>("taskOutcome.list", { since: sinceMs })
  const filter = repoFlag
    ? await repoFilter(runtime, repoFlag, [
        ...allTasks.map((t) => t.repo),
        ...automations.flatMap((a) => (a.repo ? [a.repo] : [])),
        ...outcomes.map((row) => row.repo),
      ])
    : { target: null, matches: () => true, unresolvableRepos: [] }

  const tasks: SerializedTask[] = []
  for (const task of allTasks) {
    if ((task.kind ?? "task") !== "task") continue
    if ((epochOf(task.updatedAt) ?? 0) < sinceMs) continue
    if (filter.matches(task.repo)) tasks.push(task)
  }

  const runs: AutomationRun[] = []
  for (const automation of automations) {
    if (repoFlag && !(automation.repo && filter.matches(automation.repo))) continue
    const page = await daemon.request<{ runs: AutomationRun[] }>("automation.runs", { id: automation.id })
    for (const run of page.runs) {
      if ((epochOf(run.at) ?? 0) >= sinceMs) runs.push(run)
    }
  }

  return {
    ...buildDigest(
      filter.target,
      sinceMs,
      tasks,
      runs,
      outcomes.filter((row) => filter.matches(row.repo)),
    ),
    ...(filter.unresolvableRepos.length > 0 ? { unresolvableRepos: filter.unresolvableRepos } : {}),
  }
}

export const DIGEST_VERB: VerbSpec = {
  name: "digest",
  brief: "Summarize a repo's recent agent work: tasks touched and routine outcomes.",
  group: "read",
  summary:
    "Aggregate recent agent work: tasks touched in the window, routine run outcomes, and how sessions ended (`outcomes`: merged / closed / abandoned, with tau and estimated USD per merged session; `costPerMerged` also counts what closed and abandoned sessions spent). Reads state Rove already persists — the measurement any workflow change has to move.",
  flags: [
    {
      name: "repo",
      type: "string",
      placeholder: "PATH",
      description: "Only this repo (git toplevel); every repo when omitted. Relative paths resolve against $PWD.",
    },
    {
      name: "since-days",
      type: "int",
      default: String(DEFAULT_SINCE_DAYS),
      placeholder: "N",
      description: "Look-back window in days.",
    },
  ],
  handler: digest,
}
