import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { resolveRoveSpawn } from "../../client/daemon-process.ts"
import type { Delivery } from "../contracts/delivery-contracts.ts"
import type { ApiEnvelope, SerializedTask } from "../contracts/protocol.ts"
import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { prSettledInto, readPrNow } from "../pr/pr-now.ts"
import { ptyScopeFor } from "../pty/pty-alias.ts"
import { gitBinary } from "../worktree/git-binary.ts"
import { type SessionFacts, WORKFLOW_TIMING, type WorkflowHost } from "./host.ts"
import { prsOfTask } from "./pull-requests.ts"

const ENGINE_TAB = "tab-1"
const GIT_OUTPUT_MAX = 32 * 1024 * 1024

export const WORKFLOW_WORKER_COMMAND = "_workflow-worker"

const run = promisify(execFile)

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run(gitBinary(), ["-C", cwd, ...args], { maxBuffer: GIT_OUTPUT_MAX })
  return stdout.trim()
}

export function daemonWorkflowHost(context: () => DaemonHandlerContext): WorkflowHost {
  const ctx = context()
  const { runtime, orch } = ctx
  const api: WorkflowHost["api"] = async (verb, params, route) => {
    const envelope = await context().selfLink.request<ApiEnvelope>("api.invoke", { verb, params, ...route })
    if (!envelope.ok) throw Object.assign(new Error(envelope.error.message), { code: envelope.error.code })
    return envelope.result as Record<string, unknown>
  }
  const farFacts = async (taskId: string, machine: string): Promise<SessionFacts> => {
    const [refs, seen] = await Promise.all([
      api("worktree-refs", { "task-id": taskId }, { machine }),
      api("collect", { "task-ids": taskId }, { machine }),
    ])
    const [commit] = refs.commits as { sha: string }[]
    const changes = (seen.tasks as { changes: { added: number; deleted: number } | null }[])[0]?.changes
    return { head: commit?.sha ?? null, dirty: changes ? changes.added + changes.deleted > 0 : false }
  }
  return {
    timing: WORKFLOW_TIMING,
    gates: ctx.gates,
    apiCommand: runtime.roveApiInvocation(),
    api,
    async deliveries(taskId, machine) {
      if (!machine) return ctx.deliveries.listForTask(taskId)
      return (await api("deliveries", { "task-id": taskId }, { machine })).deliveries as Delivery[]
    },
    async findTask(groupId, machine) {
      const tasks = machine
        ? ((await api("list", { fields: "id,groupId" }, { machine })).tasks as { id: string; groupId?: string }[])
        : orch.listTasks()
      return tasks.find((task) => task.groupId === groupId)?.id
    },
    async facts(taskId, machine) {
      if (machine) return farFacts(taskId, machine)
      const path = orch.getTask(taskId)?.worktreePath
      if (!path) throw new Error(`session ${taskId} has no worktree`)
      const inside = await git(path, "rev-parse", "--is-inside-work-tree").catch(() => "false")
      if (inside !== "true") return { head: null, dirty: false }
      return { head: await git(path, "rev-parse", "HEAD"), dirty: (await git(path, "status", "--porcelain")) !== "" }
    },
    async pullRequests(taskId, machine) {
      if (machine) {
        const { task } = await api("get-task", { "task-id": taskId }, { machine })
        return prsOfTask(task as SerializedTask)
      }
      await readPrNow(orch, runtime, taskId, prSettledInto(context().outcomes)).catch((err) =>
        logDaemonError("workflow-pr", err),
      )
      const task = orch.getTask(taskId)
      return task ? prsOfTask(task) : []
    },
    async stopEngine(taskId) {
      if (!orch.getTask(taskId)) return
      await runtime.stopTaskEngineTab(taskId, ENGINE_TAB, ptyScopeFor(orch.listTasks(), taskId))
    },
    engineBusy: (taskId) => {
      const state = ctx.activity.stateOf(taskId, ENGINE_TAB)
      return state === "running" || state === "permission_needed"
    },
    limits: () => runtime.workflowLimits(),
    workerArgv: (runId) => resolveRoveSpawn([WORKFLOW_WORKER_COMMAND, runId]),
  }
}
