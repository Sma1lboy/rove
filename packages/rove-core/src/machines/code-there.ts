import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import type { LandPreflightResult, Published } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { ApiParams, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { VendorId } from "../types/vendor.ts"
import { failure, thrown } from "./failure.ts"
import { forwardVerb, requireMachine } from "./forward.ts"
import { linkedWorktree } from "./remote-workspace.ts"

export interface CodePlace {
  readonly machine: string
  readonly taskId: string
}

export interface SyncedThere {
  readonly baseRef: string
  readonly alreadyCurrent: boolean
}

export function codeThere(
  task: { readonly title: string } & Partial<Pick<SerializedTask, "worktreePath" | "workspace">>,
): CodePlace | undefined {
  if (task.workspace?.backend !== "remote") return undefined
  const link = linkedWorktree(task.worktreePath || undefined)
  if (link) return link
  throw thrown(
    failure("NO_WORKTREE", `Rove cannot tell which computer has the files of "${task.title}", so nothing was done`, {
      hint: "finish it from Rove on that computer",
    }),
  )
}

async function ask<T>(place: CodePlace, verb: string, params: ApiParams = {}): Promise<T> {
  const answer = await forwardVerb(requireMachine(place.machine), verb, { "task-id": place.taskId, ...params })
  if (answer.ok) return answer.result as T
  throw thrown(answer)
}

export async function enginesThere(machine: string): Promise<readonly VendorId[]> {
  const answer = await forwardVerb(requireMachine(machine), "engine-list", { status: true })
  if (!answer.ok) throw thrown(answer)
  const { engines } = answer.result as { engines: readonly { id: VendorId; installed?: boolean }[] }
  return engines.filter((engine) => engine.installed !== false).map((engine) => engine.id)
}

type TwinTask = Pick<SerializedTask, "branch" | "worktreePath" | "workspace">

async function ownBranch(place: CodePlace): Promise<void> {
  const { task } = await ask<{ task: TwinTask }>(place, "get-task")
  if (task.workspace?.backend === "remote")
    throw new ApiError(
      `the files of this session are not on "${place.machine}" but on "${task.workspace.machine}"`,
      "NO_WORKTREE",
      { machine: place.machine, hint: `finish it from Rove on ${place.machine}` },
    )
  if (task.branch) return
  throw new ApiError(
    `this session works in an existing folder on "${place.machine}", so it has no branch of its own`,
    "NO_WORKTREE",
    {
      machine: place.machine,
      hint: `finish the work in ${task.worktreePath || "that folder"} on ${place.machine}`,
    },
  )
}

export async function publishPreflight(place: CodePlace): Promise<LandPreflightResult> {
  await ownBranch(place)
  return ask(place, "land", { "dry-run": true })
}

export async function publishThere(place: CodePlace): Promise<Published> {
  await ownBranch(place)
  return ask(place, "publish")
}

export async function syncThere(place: CodePlace, repo?: string): Promise<SyncedThere> {
  await ownBranch(place)
  return ask(place, "sync", repo ? { repo } : {})
}
