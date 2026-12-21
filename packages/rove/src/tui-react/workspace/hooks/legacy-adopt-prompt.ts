import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { ApiEnvelope } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { useEffect, useRef } from "react"
import type { KVContext } from "../../context/kv"
import { useOptionalNotifications } from "../../context/notifications"
import { t } from "../../i18n"
import type { DialogContext } from "../../ui/dialog"
import { DialogChoice } from "../../ui/dialog-choice"

export const LEGACY_ADOPT_DISMISSED_KEY = "notice.legacyAdoptDismissed"
const LISTED = 6

export interface LegacyAdoptOrchestrator {
  legacyAdoptedTasks(): Promise<readonly Task[]>
  ensureProject(repo: string): Promise<string>
  openDirectoryTask(input: { dir: string; title?: string }): Promise<Task>
}

function repoName(repo: string): string {
  return (
    repo
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1) ?? repo
  )
}

export function legacyAdoptSummary(tasks: readonly Task[]): string {
  const lines = tasks.slice(0, LISTED).map((task) => `  ${repoName(task.repo)}/${task.title}`)
  if (tasks.length > LISTED) lines.push(`  ${t("tasks.confirm.legacyAdoptMore", { count: tasks.length - LISTED })}`)
  return lines.join("\n")
}

export function legacyAdoptPrompt(tasks: readonly Task[]): string {
  const list = tasks.map((task) => `- ${task.id} · ${task.title} · ${task.worktreePath}`).join("\n")
  return t("tasks.confirm.legacyAdoptPrompt", { list })
}

async function startCleanupSession(orch: LegacyAdoptOrchestrator, tasks: readonly Task[]): Promise<string> {
  const first = tasks[0]
  if (!first) throw new Error("nothing to clean up")
  const root = await orch.ensureProject(first.repo).catch(() => null)
  const session = root
    ? await orch.openDirectoryTask({ dir: root, title: t("tasks.confirm.legacyAdoptSessionTitle") })
    : null
  const client = new RoveDaemonClient(defaultDaemonSocketPath())
  try {
    const envelope = await client.request<ApiEnvelope<{ task?: { id: string } }>>("api.invoke", {
      verb: session ? "send" : "add",
      params: {
        ...(session
          ? { "task-id": String(session.id) }
          : { repo: first.repo, title: t("tasks.confirm.legacyAdoptSessionTitle") }),
        prompt: legacyAdoptPrompt(tasks),
      },
    })
    if (!envelope.ok) throw new Error(`${envelope.error.code}: ${envelope.error.message}`)
    const id = session ? String(session.id) : envelope.result.task?.id
    if (!id) throw new Error("add returned no task")
    return id
  } finally {
    client.close()
  }
}

export function useLegacyAdoptPrompt(
  orch: LegacyAdoptOrchestrator,
  deps: {
    dialog: DialogContext
    kv: KVContext
    blocked: boolean
    enterTask: (taskId: string) => Promise<void> | void
  },
): void {
  const notif = useOptionalNotifications()
  const notifRef = useRef(notif)
  notifRef.current = notif
  const asked = useRef(false)
  const depsRef = useRef(deps)
  depsRef.current = deps
  useEffect(() => {
    if (asked.current || deps.blocked) return
    asked.current = true
    if (deps.kv.get(LEGACY_ADOPT_DISMISSED_KEY, false)) return
    void (async () => {
      const tasks = await Promise.resolve()
        .then(() => orch.legacyAdoptedTasks())
        .catch(() => [])
      if (tasks.length === 0) return
      const pick = await DialogChoice.show<"clean" | "never">(depsRef.current.dialog, {
        title: t("tasks.confirm.legacyAdoptTitle", { count: tasks.length }),
        message: t("tasks.confirm.legacyAdoptBody", { list: legacyAdoptSummary(tasks) }),
        options: [
          { value: "clean", label: t("tasks.confirm.legacyAdoptClean") },
          { value: undefined, label: t("tasks.confirm.legacyAdoptLater") },
          { value: "never", label: t("tasks.confirm.legacyAdoptNever") },
        ],
      })
      if (pick === "never") depsRef.current.kv.set(LEGACY_ADOPT_DISMISSED_KEY, true)
      if (pick !== "clean") return
      try {
        await depsRef.current.enterTask(await startCleanupSession(orch, tasks))
      } catch (err) {
        const title = t("tasks.confirm.legacyAdoptFailed", { message: userFacingErrorMessage(err) })
        notifRef.current?.notify({ kind: "error", taskId: "", tabId: "", title })
      }
    })()
  }, [orch, deps.blocked, deps.kv])
}
