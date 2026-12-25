import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { setPins } from "../engine-pick/engine-set.ts"
import type { NewSessionStart } from "../ui.ts"

export interface CodeOn {
  readonly machine: string
  readonly inPlace?: boolean
}

export function rerunPlace(task: Pick<TaskRow, "machine">, code: CodeOn | undefined): Record<string, unknown> {
  if (code) return { machine: code.machine, ...(code.inPlace ? { noWorktree: true } : {}) }
  return task.machine ? { machine: task.machine.id, engineThere: true, sentBefore: true } : {}
}

export interface RetryBrief {
  readonly codeOn?: CodeOn
  readonly prompt: string
  readonly repo: string
  readonly engine?: string
  readonly model?: string
  readonly effort?: string
  readonly baseRef?: string
  readonly extraRepos?: readonly { readonly repo: string; readonly baseRef?: string }[]
}

type RetryRow = Pick<TaskRow, "id" | "label" | "kind" | "noProject" | "machine">

export function retrySeed(task: RetryRow, brief: RetryBrief): NewSessionStart {
  const ungrouped = isUngrouped(task)
  const extras = ungrouped ? [] : (brief.extraRepos ?? [])
  return {
    ...(ungrouped ? { ungrouped: true as const } : { repo: brief.repo }),
    ...(brief.baseRef ? { baseBranch: brief.baseRef } : {}),
    ...(extras.length > 0 ? { extras } : {}),
    ...(task.machine ? { machine: task.machine.id, engineThere: true as const } : {}),
    ...(brief.codeOn ? { machine: brief.codeOn.machine } : {}),
    prompt: brief.prompt,
    ...(brief.engine ? { engine: brief.engine } : {}),
    ...(brief.engine && (brief.model || brief.effort) ? { pins: setPins(brief) } : {}),
    worktree: brief.codeOn ? !brief.codeOn.inPlace : task.kind === "task",
    retryOf: { id: task.id, label: task.label },
  }
}

export function seededRepos(start: string | undefined, seed: Pick<NewSessionStart, "extras">): readonly string[] {
  return start ? [start, ...(seed.extras ?? []).map((e) => e.repo)] : []
}

export function seededBases(
  start: string | undefined,
  seed: Pick<NewSessionStart, "machine" | "baseBranch" | "extras">,
): Readonly<Record<string, string>> {
  if (!start) return {}
  return {
    ...(seed.baseBranch && !seed.machine ? { [start]: seed.baseBranch } : {}),
    ...Object.fromEntries((seed.extras ?? []).flatMap((e) => (e.baseRef ? [[e.repo, e.baseRef]] : []))),
  }
}

export function composerKey(seed: NewSessionStart): string {
  return [
    seed.machine ?? "",
    seed.repo ?? "",
    seed.ungrouped ? "u" : "",
    seed.retryOf?.id ?? "",
    seed.forkOf ?? "",
    seed.runAgain ?? "",
    seed.loadingRetry ?? "",
    seed.handoff?.taskId ?? "",
    seed.handoff?.tabId ?? "",
    seed.baseBranch ?? "",
    seed.worktree === undefined ? "" : String(seed.worktree),
  ].join("\0")
}

export function retryCommandFrom(
  seed: Pick<NewSessionStart, "retryOf" | "engine">,
  engine: string,
): string | undefined {
  return seed.retryOf && seed.engine && seed.engine === engine ? seed.retryOf.id : undefined
}
