import type { DiffRefs, WorktreeDiff } from "@sma1lboy/rove-client/worktree/review-read.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { readOutcomes } from "@sma1lboy/rove-core/verify/outcomes.ts"
import type { OutcomeRecord } from "@sma1lboy/rove-core/verify/types.ts"
import { runWorktreeGit } from "@sma1lboy/rove-core/worktree/content.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { taskRepos } from "@sma1lboy/rove-daemon/task-tree.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, taskId, taskWorktree } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"

const MAX_TASKS = 32
const GIT_TIMEOUT_MS = 10_000
const SEVERITY: Record<OutcomeRecord["verdict"], number> = { SKIPPED: 0, PASS: 1, WARN: 2, BLOCK: 3 }

export interface TaskVerdict {
  readonly verdict: OutcomeRecord["verdict"]
  readonly findings: number
  readonly current: boolean
}

function taskIds(args: Args): string[] {
  const ids = args.taskIds
  if (!Array.isArray(ids) || ids.length > MAX_TASKS)
    throw new BridgeError("BAD_ARGS", `taskIds must be a list of at most ${MAX_TASKS} task ids`)
  return ids.map((id) => taskId({ taskId: id }))
}

async function cleanHead(worktree: string): Promise<string | null> {
  const res = await runWorktreeGit(worktree, ["status", "--porcelain=v2", "--branch"], { timeoutMs: GIT_TIMEOUT_MS })
  if (res.status !== 0) return null
  const lines = (res.stdout ?? "").split("\n").filter(Boolean)
  if (lines.some((line) => !line.startsWith("#"))) return null
  return lines.find((line) => line.startsWith("# branch.oid "))?.slice("# branch.oid ".length) ?? null
}

async function remoteVerdict(api: BridgeApi, id: string): Promise<TaskVerdict | undefined> {
  const task = flag("task-id", id)
  const { records } = await api.verb<{ records: readonly OutcomeRecord[] }>("outcomes", [task])
  const record = records.at(-1)
  if (!record) return undefined
  const [{ task: far }, diff, refs] = await Promise.all([
    api.verb<{ task: SerializedTask }>("get-task", [task]),
    api.verb<WorktreeDiff>("worktree-diff", [task]),
    api.verb<DiffRefs>("worktree-refs", [task]),
  ])
  if (far.extraRepos?.length) return undefined
  const head = refs.commits[0]?.sha
  const clean = !diff.files.some((file) => file.scope === "working")
  return {
    verdict: record.verdict,
    findings: record.findingCount,
    current: clean && !!head && record.head?.startsWith(head) === true,
  }
}

async function verdictOf(
  api: BridgeApi,
  id: string,
  records: readonly OutcomeRecord[],
): Promise<TaskVerdict | undefined> {
  if (api.machineOf?.(id) !== undefined)
    return remoteVerdict(api, id).catch((err: unknown) => {
      if (err instanceof BridgeError && err.code === "NO_WORKTREE") return undefined
      throw err
    })
  if (records.length === 0) return undefined
  const found = await taskWorktree<SerializedTask>(api, id).catch((err: unknown) => {
    if (err instanceof BridgeError && err.code === "NO_WORKTREE") return null
    throw err
  })
  if (!found || isRemoteWorkspace(found.worktree)) return undefined
  const repos = taskRepos(found.task).map((repo) => ({
    worktree: repo.worktreePath,
    record: records.findLast((record) => record.repo === repo.repo),
  }))
  const reviewed = repos.flatMap(({ record }) => (record ? [record] : []))
  if (reviewed.length === 0) return undefined
  const current = await Promise.all(
    repos.map(async ({ worktree, record }) => !!record?.head && (await cleanHead(worktree)) === record.head),
  )
  return {
    verdict: reviewed.reduce((worst, record) => (SEVERITY[record.verdict] > SEVERITY[worst.verdict] ? record : worst))
      .verdict,
    findings: reviewed.reduce((sum, record) => sum + record.findingCount, 0),
    current: current.every(Boolean),
  }
}

export const VERDICT_OPS: OpTable = {
  "verify.verdicts": {
    kind: "read",
    destructive: false,
    wraps:
      "readOutcomes (the verify ledger) + git status: each task's latest verdict, and whether it is about the clean current HEAD; verbs outcomes + worktree-diff + worktree-refs for a task on another machine",
    async run(args, { api }) {
      const ids = taskIds(args)
      const records = readOutcomes({ limit: 0 })
      const failed: unknown[] = []
      const unread: string[] = []
      const found = await Promise.all(
        ids.map(async (id) => {
          const own = records.filter((r) => r.taskId === id)
          const verdict = await verdictOf(api, id, own).catch((err: unknown) => {
            if (api.machineOf?.(id) === undefined) throw err
            failed.push(err)
            unread.push(id)
          })
          return [id, verdict] as const
        }),
      )
      if (failed.length > 0 && failed.length === ids.length) throw failed[0]
      const verdicts = Object.fromEntries(found.filter(([, verdict]) => verdict))
      return unread.length > 0 ? { verdicts, unread } : { verdicts }
    },
  },
}
