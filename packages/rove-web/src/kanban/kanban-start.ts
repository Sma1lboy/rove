import type { BridgeClient } from "../bridge.ts"
import type { EnginePins } from "../engine-pick/engine-set.ts"
import { errorMessage } from "../mods/pages-kit.ts"
import { startInCheckout } from "../new-session/new-session.ts"

export type Placement = "worktree" | "project"
export const PLACEMENTS: readonly Placement[] = ["worktree", "project"]

export interface StoryRef {
  readonly id: number
  readonly title: string
}

export interface StartRequest {
  readonly repo: string
  readonly issue: StoryRef
  readonly engine: string
  readonly pins: EnginePins
  readonly placement: Placement
}

export interface StartResult {
  readonly taskId: string
  readonly warnings: readonly { readonly kind: "link" | "status"; readonly error: string }[]
}

export async function startStory(client: BridgeClient, req: StartRequest): Promise<StartResult> {
  const where = req.placement === "project" ? "project" : "worktree"
  const { title, prompt } = await client.request<{ title: string; prompt: string }>("issue.prompt", {
    repo: req.repo,
    id: req.issue.id,
    where,
  })
  const warnings: StartResult["warnings"][number][] = []
  if (req.placement !== "project") {
    /* act-ok: 3 start flow has busy */
    const { taskId } = await client.request<{ taskId: string }>("task.create", {
      repo: req.repo,
      engine: req.engine,
      ...req.pins,
      title,
      prompt,
    })
    await client
      /* act-ok: 3 start flow has busy */
      .request("issue.update", { repo: req.repo, id: req.issue.id, task: taskId })
      .catch((err: unknown) => warnings.push({ kind: "link", error: errorMessage(err) }))
    return { taskId, warnings }
  }
  const taskId = await startInCheckout(
    (op, args) => client.request(op, args),
    req.repo,
    req.engine,
    title,
    prompt,
    undefined,
    req.pins,
  )
  if (!taskId) throw new Error("the session did not start")
  await client
    /* act-ok: 3 start flow has busy */
    .request("issue.setStatus", { repo: req.repo, id: req.issue.id, status: "doing" })
    .catch((err: unknown) => warnings.push({ kind: "status", error: errorMessage(err) }))
  return { taskId, warnings }
}
