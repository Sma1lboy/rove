import { basename } from "node:path"
import type { DaemonOrchestrator, DaemonTask, VendorId } from "../contracts/contracts.ts"
import type { DocAuthor } from "../contracts/doc-contracts.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { SharedTabs } from "../stores/tabs-ops.ts"
import { callExplains } from "./doc-evidence.ts"
import type { OpenVersion } from "./doc-history.ts"
import { ProjectDocs, docProject } from "./project-docs.ts"

const LOOK_BACK_MS = 15 * 60_000
const CLOCK_SLACK_MS = 2_000

export interface AuthorDeps {
  readonly homeDir: string | undefined
  readonly orch: Pick<DaemonOrchestrator, "listTasks">
  readonly runtime: Pick<DaemonRuntimeAdapter, "toolCallsNaming">
  readonly tabsOf: (taskId: string) => SharedTabs | null
  readonly liveSessions: () => readonly { taskId: string; tabId?: string; sessionId?: string }[]
}

interface Conversation {
  readonly task: DaemonTask
  readonly tabId?: string
  readonly sessionId: string
  readonly vendor: VendorId
}

function conversationsFor(folder: string, deps: AuthorDeps): Conversation[] {
  const docs = new ProjectDocs(deps.homeDir)
  const live = deps.liveSessions()
  const found = new Map<string, Conversation>()
  for (const task of deps.orch.listTasks()) {
    if (task.archived) continue
    try {
      if (docs.folder(docProject(task)) !== folder) continue
    } catch {
      continue
    }
    const add = (sessionId: unknown, vendor: unknown, tabId?: string) => {
      if (typeof sessionId !== "string" || !sessionId) return
      const engine = (typeof vendor === "string" && vendor ? vendor : task.vendor) as VendorId | undefined
      if (engine) found.set(sessionId, { task, sessionId, vendor: engine, ...(tabId ? { tabId } : {}) })
    }
    const tabs = deps.tabsOf(task.id)?.tabs ?? []
    for (const tab of tabs) if (tab.kind === "engine") add(tab.sessionId, tab.vendor, tab.id)
    for (const row of live)
      if (row.taskId === task.id) add(row.sessionId, tabs.find((tab) => tab.id === row.tabId)?.vendor, row.tabId)
  }
  return [...found.values()]
}

const spanOf = ({ version, previous }: OpenVersion) => {
  const until = Date.parse(version.at)
  return { after: previous ? Date.parse(previous.at) : until - LOOK_BACK_MS, until: until + CLOCK_SLACK_MS }
}

export async function authorsOf(
  folder: string,
  changes: readonly OpenVersion[],
  deps: AuthorDeps,
): Promise<DocAuthor[]> {
  const read = deps.runtime.toolCallsNaming
  if (!read || changes.length === 0) return changes.map(() => ({ kind: "unknown" }))
  const spans = changes.map(spanOf)
  const since = Math.min(...spans.map((span) => span.after))
  const until = Math.max(...spans.map((span) => span.until))
  const words = [basename(folder)]
  const said = await Promise.all(
    conversationsFor(folder, deps).map(async (who) => {
      const cwd = who.task.worktreePath || who.task.repo
      return { who, calls: await read(who.vendor, who.sessionId, { words, cwd, since, until }).catch(() => []) }
    }),
  )
  return changes.map((change, i): DocAuthor => {
    const { after, until } = spans[i] as ReturnType<typeof spanOf>
    const [only, ...others] = said.filter(({ calls }) =>
      calls.some(({ at, input }) => at > after && at <= until && callExplains(input, folder, change)),
    )
    if (!only || others.length > 0) return { kind: "unknown" }
    const { task, tabId } = only.who
    return { kind: "session", taskId: task.id, title: task.title, ...(tabId ? { tabId } : {}) }
  })
}
