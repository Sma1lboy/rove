import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import type { LandPreflightResult } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { ApiParams, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { failure, thrown, tooOld } from "./failure.ts"
import { forwardVerb, requireMachine } from "./forward.ts"
import { linkedWorktree } from "./remote-workspace.ts"

export interface CodePlace {
  readonly machine: string
  readonly taskId: string
}

export interface Published {
  readonly branch: string
  readonly pushed: boolean
  readonly pr: { readonly url: string } | null
  readonly prError?: string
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
  throw thrown(answer.error.code === "UNKNOWN_VERB" ? tooOld(place.machine) : answer)
}

type TwinTask = Pick<SerializedTask, "branch" | "worktreePath" | "workspace" | "extraRepos">

async function ownBranch(place: CodePlace): Promise<TwinTask> {
  const { task } = await ask<{ task: TwinTask }>(place, "get-task")
  if (task.workspace?.backend === "remote")
    throw new ApiError(
      `the files of this session are not on "${place.machine}" but on "${task.workspace.machine}"`,
      "NO_WORKTREE",
      { machine: place.machine, hint: `finish it from Rove on ${place.machine}` },
    )
  if (task.branch) return task
  throw new ApiError(
    `this session works in an existing folder on "${place.machine}", so it has no branch of its own`,
    "NO_WORKTREE",
    {
      machine: place.machine,
      hint: `finish the work in ${task.worktreePath || "that folder"} on ${place.machine}`,
    },
  )
}

async function oneRepo(place: CodePlace): Promise<void> {
  const { extraRepos } = await ownBranch(place)
  if (!extraRepos?.length) return
  throw new ApiError(
    `this session covers ${extraRepos.length + 1} repositories on "${place.machine}", and Rove opens a pull request for only one from here`,
    "MACHINE_UNSUPPORTED",
    { machine: place.machine, hint: `push each repository from ${place.machine}, or land it from Rove there` },
  )
}

export async function publishPreflight(place: CodePlace): Promise<LandPreflightResult> {
  await oneRepo(place)
  return ask(place, "land", { "dry-run": true })
}

export async function publishThere(place: CodePlace): Promise<Published> {
  await oneRepo(place)
  return ask(place, "publish")
}

export async function syncThere(place: CodePlace, repo?: string): Promise<SyncedThere> {
  await ownBranch(place)
  return ask(place, "sync", repo ? { repo } : {})
}
