import { type WorkspaceRemount, workspaceCapabilities } from "../../workspace.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import type { NoticeEventPayload } from "../contracts/protocol.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { startTicker } from "../runtime/ticker.ts"

export const REMOUNT_TICK_MS = 30 * 1000
const REMOUNT_WAIT_MS = 10 * 1000

export interface RemountDeps {
  listTasks(): readonly DaemonTask[]
  remount(id: string): Promise<WorkspaceRemount | null>
  publish(notice: NoticeEventPayload): void
  heard(): boolean
  now(): number
  readonly waitMs?: number
}

export function createRemountCheck(deps: RemountDeps): () => Promise<void> {
  const refused = new Set<string>()
  const busy = new Set<string>()
  const untold: NoticeEventPayload[] = []
  const tell = (task: DaemonTask, title: string, body: string): void => {
    logDaemonInfo("remount", `${task.id} ${title}: ${body}`)
    untold.push({ title, body, kind: "needs_input", taskId: task.id, at: deps.now(), source: "remount" })
  }
  const checkOne = async (task: DaemonTask): Promise<void> => {
    try {
      const back = await deps.remount(task.id)
      refused.delete(task.id)
      if (!back) return
      const to = back.checkpoint === undefined ? "where it started" : `checkpoint ${back.checkpoint}`
      tell(
        task,
        `LayerFS stopped: ${task.title}`,
        `The folder is back at ${to}. Later changes are gone. Restart the engine if it reports errors.`,
      )
    } catch (err) {
      if (refused.has(task.id)) return
      refused.add(task.id)
      const why = err instanceof Error ? err.message : String(err)
      tell(task, `LayerFS could not remount: ${task.title}`, why)
    }
  }
  return async () => {
    const mounted = deps
      .listTasks()
      .filter((t) => workspaceCapabilities(t).mounted && t.worktreePath && !t.sharesWorkspaceOf && !t.deletion)
    for (const task of mounted) {
      if (busy.has(task.id)) continue
      busy.add(task.id)
      const checked = checkOne(task).finally(() => busy.delete(task.id))
      await settledWithin(checked, deps.waitMs ?? REMOUNT_WAIT_MS)
    }
    if (deps.heard()) for (const notice of untold.splice(0)) deps.publish(notice)
  }
}

function settledWithin(work: Promise<void>, ms: number): Promise<void> {
  const late = Promise.withResolvers<void>()
  const timer = setTimeout(late.resolve, ms)
  return Promise.race([work, late.promise]).finally(() => clearTimeout(timer))
}

export function startRemountWatch(deps: RemountDeps): () => Promise<void> {
  return startTicker({ name: "remount", tickMs: REMOUNT_TICK_MS, immediate: true, run: createRemountCheck(deps) })
}
