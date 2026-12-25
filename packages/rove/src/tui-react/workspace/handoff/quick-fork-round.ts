import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type EnginePick, setLastActiveVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import { startTaskSessionWithPromptAdapter } from "../../../core/daemon-session-adapter"
import { planRound } from "../../../core/round"

export interface RoundOrchestrator {
  createTask(
    input: { repo: string; baseRef: string; vendor: VendorId; groupId?: string; title?: string } & EnginePick,
  ): Promise<Task>
  setPrompt(id: string, prompt: string): Promise<void>
  readonly rpc: DaemonRpcClient
}

export interface RoundOutcome {
  readonly started: readonly string[]
  readonly failures: readonly string[]
  readonly created: readonly string[]
}

export type RoundDeliver = (rpc: DaemonRpcClient, taskId: string, prompt: string) => Promise<boolean>

const realDeliver: RoundDeliver = async (rpc, taskId, prompt) =>
  (await startTaskSessionWithPromptAdapter(rpc, taskId, prompt)).started

export async function runQuickForkRound(
  orch: RoundOrchestrator,
  repo: string,
  input: {
    readonly baseRef: string
    readonly vendor: VendorId
    readonly prompt: string
    readonly attempts: number
  } & EnginePick,
  deliver: RoundDeliver = realDeliver,
): Promise<RoundOutcome> {
  setLastActiveVendor(input.vendor)
  addSavedRepo(repo)

  const plan = planRound(input.attempts)
  const created: string[] = []
  const failures: string[] = []
  for (const sibling of plan) {
    try {
      const task = await orch.createTask({
        repo,
        baseRef: input.baseRef,
        vendor: input.vendor,
        ...(input.model ? { model: input.model } : {}),
        ...(input.modelEffort ? { modelEffort: input.modelEffort } : {}),
        ...sibling,
      })
      created.push(task.id)
    } catch (err) {
      failures.push(`create: ${errorMessage(err)}`)
      break
    }
  }

  const settled = await Promise.allSettled(created.map((id) => deliver(orch.rpc, id, input.prompt)))
  const started: string[] = []
  settled.forEach((result, i) => {
    const id = created[i] ?? ""
    if (result.status === "fulfilled" && result.value) {
      started.push(id)
      return
    }
    failures.push(
      result.status === "rejected" ? `${id}: ${errorMessage(result.reason)}` : `${id}: prompt not delivered`,
    )
  })

  await Promise.all(created.map((id) => orch.setPrompt(id, input.prompt).catch(() => undefined)))

  return { started, failures, created }
}
