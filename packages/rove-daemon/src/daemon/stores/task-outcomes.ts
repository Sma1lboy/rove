import { appendFile, mkdir, readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { workspaceCapabilities } from "../../workspace.ts"
import type {
  AgentTurnRecord,
  DaemonOrchestrator,
  DaemonTask,
  TaskOutcome,
  TaskOutcomeResult,
  TaskPRStatus,
} from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeTextAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import type { PrUrlRunner } from "../pr/pr-status-collector.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { salvageUnreadable } from "./store-salvage.ts"

const MAX_ROWS = 10_000
const RANK: Record<TaskOutcomeResult, number> = { abandoned: 0, closed: 1, merged: 2 }

export function defaultTaskOutcomesPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "task-outcomes.jsonl")
}

export interface TaskOutcomeDeps {
  readonly orch: Pick<DaemonOrchestrator, "getTask">
  readonly turnsOf: (taskId: string) => readonly AgentTurnRecord[]
  readonly runtime: Pick<DaemonRuntimeAdapter, "prStatus" | "turnsUsd">
  readonly viewPr: PrUrlRunner
}

interface SessionPr {
  readonly url?: string
  readonly status?: TaskPRStatus
}

function prsOf(task: DaemonTask): SessionPr[] {
  const own = [task.prStatus, ...(task.extraRepos ?? []).map((repo) => repo.prStatus)]
  const byUrl = new Map<string, SessionPr>()
  for (const { url, status } of task.sessionPrs ?? []) byUrl.set(url.toLowerCase(), { url, status })
  for (const status of own)
    if (status)
      byUrl.set(
        (status.url ?? `#${status.number}`).toLowerCase(),
        status.url ? { url: status.url, status } : { status },
      )
  return [...byUrl.values()]
}

function prResult(prs: readonly SessionPr[]): TaskOutcomeResult | null {
  if (prs.some((pr) => pr.status?.lifecycle === "merged")) return "merged"
  return prs.length > 0 && prs.every((pr) => pr.status?.lifecycle === "closed") ? "closed" : null
}

function sumLines(prs: readonly SessionPr[], side: "additions" | "deletions"): number | null {
  const known = prs.flatMap((pr) => pr.status?.[side] ?? [])
  return known.length > 0 ? known.reduce((a, b) => a + b, 0) : null
}

function sumTokens(turns: readonly AgentTurnRecord[]): TaskOutcome["tokens"] {
  const sum = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
  for (const { usage } of turns) {
    sum.input += usage?.input_tokens ?? 0
    sum.cacheRead += usage?.cache_read_input_tokens ?? 0
    sum.cacheWrite += usage?.cache_creation_input_tokens ?? 0
    sum.output += usage?.output_tokens ?? 0
  }
  return sum
}

const total = (n: TaskOutcome["tokens"]): number => n.input + n.cacheRead + n.cacheWrite + n.output

function parseRow(line: string): TaskOutcome | null {
  try {
    const row = JSON.parse(line) as TaskOutcome
    const tokens = row?.tokens
    const sound =
      typeof row?.taskId === "string" &&
      typeof row.repo === "string" &&
      Number.isFinite(Date.parse(row.endedAt)) &&
      Object.hasOwn(RANK, row.result) &&
      !!tokens &&
      Number.isFinite(total(tokens))
    return sound ? row : null
  } catch {
    return null
  }
}

export class TaskOutcomesStore {
  private readonly rows = new Map<string, TaskOutcome>()
  private rewriteNext = false

  constructor(
    private readonly path: string,
    private readonly deps: TaskOutcomeDeps,
  ) {}

  async init(): Promise<void> {
    await serialized(this.path, async () => {
      const text = await readFile(this.path, "utf8").catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "ENOENT") salvageUnreadable(this.path, "task-outcomes-load", err)
        return ""
      })
      let bad = 0
      for (const line of text.split("\n")) {
        if (!line.trim()) continue
        const row = parseRow(line)
        if (row) this.rows.set(row.taskId, row)
        else bad++
      }
      if (bad > 0) salvageUnreadable(this.path, "task-outcomes-load", new Error(`${bad} unusable rows`))
      this.rewriteNext = bad > 0 || (text !== "" && !text.endsWith("\n"))
    })
  }

  async settle(taskId: string, how: { readonly landed?: boolean; readonly justNow?: boolean } = {}): Promise<void> {
    const task = this.deps.orch.getTask(taskId)
    if (!task) return
    const at = how.landed || how.justNow ? Date.now() : undefined
    await this.record(task, this.deps.turnsOf(taskId), how.landed ? "merged" : null, at)
  }

  async settleDeleted(task: DaemonTask): Promise<void> {
    const turns = this.deps.turnsOf(task.id)
    const couldMerge = workspaceCapabilities(task).ownsBranch && (!task.worktreeOnly || turns.length > 0)
    await this.record(task, turns, couldMerge ? "abandoned" : null)
    if (this.rows.get(task.id)?.result !== "abandoned") return
    void this.recheck(task, turns).catch((err) => logDaemonError("task-outcomes-recheck", err))
  }

  async list(since?: number): Promise<TaskOutcome[]> {
    for (const taskId of [...this.rows.keys()]) await this.settle(taskId)
    const rows = [...this.rows.values()]
    return since === undefined ? rows : rows.filter((row) => Date.parse(row.endedAt) >= since)
  }

  private async recheck(task: DaemonTask, turns: readonly AgentTurnRecord[]): Promise<void> {
    if (task.repo.startsWith("ssh://")) return
    const ask = async (ref: string, cwd?: string): Promise<TaskPRStatus | null> => {
      const result = await this.deps.viewPr(ref, cwd)
      return result.kind === "pr" ? this.deps.runtime.prStatus.mapView(result.view, at) : null
    }
    const at = new Date().toISOString()
    const known = prsOf(task)
    const sessionPrs = await Promise.all(
      known.flatMap(({ url, status }) =>
        url ? [ask(url).then((fresh) => ({ url, addedAt: at, status: fresh ?? status }))] : [],
      ),
    )
    if (known.length === 0 && task.branch && !/^\d+$/.test(task.branch)) {
      const status = await ask(task.branch, task.repo)
      if (status?.url) sessionPrs.push({ url: status.url, addedAt: at, status })
    }
    await this.record({ ...task, prStatus: undefined, extraRepos: undefined, sessionPrs }, turns, null)
  }

  private async record(
    task: DaemonTask,
    turns: readonly AgentTurnRecord[],
    fallback: TaskOutcomeResult | null,
    at?: number,
  ): Promise<void> {
    if (task.sharesWorkspaceOf) return
    await serialized(this.path, async () => {
      const prior = this.rows.get(task.id)
      const next = this.build(task, turns, fallback, at, prior)
      if (!next || (prior && JSON.stringify(prior) === JSON.stringify(next))) return
      this.rows.set(task.id, next)
      for (const oldest of this.rows.keys()) {
        if (this.rows.size <= MAX_ROWS) break
        this.rows.delete(oldest)
        this.rewriteNext = true
      }
      await this.write(next, prior !== undefined)
    })
  }

  private build(
    task: DaemonTask,
    turns: readonly AgentTurnRecord[],
    fallback: TaskOutcomeResult | null,
    at: number | undefined,
    prior: TaskOutcome | undefined,
  ): TaskOutcome | null {
    const prs = prsOf(task)
    const [result] = [prior?.result, prResult(prs), fallback]
      .filter((r): r is TaskOutcomeResult => !!r)
      .sort((a, b) => RANK[b] - RANK[a])
    if (!result) return null
    const settled = prs.filter((pr) => pr.status?.lifecycle === result)
    const last = turns.reduce<AgentTurnRecord | undefined>((a, b) => (a && a.endedAt > b.endedAt ? a : b), undefined)
    const tokens = sumTokens(turns)
    const kept = prior && total(prior.tokens) > total(tokens) ? prior : undefined
    return {
      taskId: task.id,
      title: task.title,
      repo: task.repo,
      vendor: kept?.vendor ?? last?.vendor ?? task.vendor ?? null,
      model: kept?.model ?? last?.model ?? task.model ?? null,
      createdAt: task.createdAt,
      endedAt: prior?.endedAt ?? new Date(at ?? last?.endedAt ?? task.updatedAt).toISOString(),
      result,
      pr: settled.find((pr) => pr.url)?.url ?? prior?.pr ?? null,
      additions: sumLines(settled, "additions") ?? prior?.additions ?? null,
      deletions: sumLines(settled, "deletions") ?? prior?.deletions ?? null,
      tokens: kept?.tokens ?? tokens,
      usd: kept ? kept.usd : turns.length > 0 ? (this.deps.runtime.turnsUsd?.(turns) ?? null) : null,
    }
  }

  private async write(row: TaskOutcome, replaces: boolean): Promise<void> {
    try {
      if (replaces || this.rewriteNext) {
        const text = [...this.rows.values()].map((r) => `${JSON.stringify(r)}\n`).join("")
        await writeTextAtomic(this.path, text, OWNER_ONLY_FILE_MODE)
        this.rewriteNext = false
        return
      }
      await mkdir(dirname(this.path), { recursive: true })
      await appendFile(this.path, `${JSON.stringify(row)}\n`, { mode: OWNER_ONLY_FILE_MODE })
    } catch (err) {
      this.rewriteNext = true
      logDaemonError("task-outcomes-write", err)
    }
  }
}
