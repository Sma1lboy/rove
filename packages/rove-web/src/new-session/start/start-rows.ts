import { ulid } from "@sma1lboy/rove-core/orchestrator/index/ulid.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import type { TaskRow } from "rove-bridge/protocol"

export interface StartRowsInput {
  readonly engines: readonly { readonly id: string; readonly name: string; readonly protocol?: string }[]
  readonly repo: string
  readonly kind: "task" | "dir"
  readonly noProject?: true
  readonly words: string
  readonly model?: string
  readonly workspaceOn?: string
  readonly machine?: TaskRow["machine"]
  readonly repoId?: string
  readonly extraRepoCount?: number
  readonly after: readonly TaskRow[]
}

export function startRows(input: StartRowsInput): TaskRow[] {
  const { engines, words, after, model, kind, repo, noProject, workspaceOn, machine, repoId, extraRepoCount } = input
  const title = deriveTitleFromPrompt(words)
  const ids = engines.map(() => ulid())
  const createdAt = new Date().toISOString()
  const last = (of: (row: TaskRow) => number) => after.reduce((top, row) => Math.max(top, of(row)), 0)
  const [order, rank] = [last((row) => row.order ?? 0), last((row) => row.rank)]
  return engines.map((engine, i) => {
    const name = engines.length > 1 ? `${title} #${i + 1}/${engines.length}` : title
    return {
      id: ids[i] as string,
      title: name,
      label: name,
      branch: "",
      repo,
      kind,
      status: "backlog",
      group: "idle",
      rank: rank + i + 1,
      order: order + i + 1,
      activity: null,
      engine: { id: engine.id, name: engine.name, ...(engine.protocol ? { protocol: engine.protocol } : {}) },
      pr: null,
      report: null,
      deleting: false,
      createdAt,
      updatedAt: createdAt,
      ...(engines.length > 1 ? { groupId: ids[0] } : {}),
      ...(model ? { model } : {}),
      ...(noProject ? { noProject } : {}),
      ...(workspaceOn ? { workspaceOn } : {}),
      ...(machine ? { machine } : {}),
      ...(repoId ? { repoId } : {}),
      ...(extraRepoCount ? { extraRepoCount } : {}),
    }
  })
}
