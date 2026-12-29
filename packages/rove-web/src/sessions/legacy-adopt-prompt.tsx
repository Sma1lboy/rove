import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { closeDialog, dialog } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"

const DISMISSED_KEY = "rove.web.legacyAdopt.dismissed"
const LISTED = 6

interface Leftover {
  readonly id: string
  readonly title: string
  readonly repo: string
  readonly worktreePath: string
}

let asked = false

const repoName = (repo: string): string =>
  repo
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .at(-1) ?? repo

function dismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1"
  } catch {
    return false
  }
}

function dismiss(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, "1")
  } catch {}
}

function summary(tasks: readonly Leftover[]): string {
  const lines = tasks.slice(0, LISTED).map((task) => `  ${repoName(task.repo)}/${task.title}`)
  if (tasks.length > LISTED) lines.push(`  ${tc("tasks", "confirm.legacyAdoptMore", { count: tasks.length - LISTED })}`)
  return lines.join("\n")
}

function prompt(tasks: readonly Leftover[]): string {
  const list = tasks.map((task) => `- ${task.id} · ${task.title} · ${task.worktreePath}`).join("\n")
  return tc("tasks", "confirm.legacyAdoptPrompt", { list })
}

export async function maybeAskLegacyAdopt(model: AppModel): Promise<void> {
  if (asked || dismissed()) return
  asked = true
  const { tasks } = await model.client
    .request<{ tasks: readonly Leftover[] }>("worktree.legacyAdopted", {})
    .catch(() => ({ tasks: [] as Leftover[] }))
  if (tasks.length === 0 || dialog.get() !== null) return
  dialog.set(<LegacyAdoptPrompt model={model} tasks={tasks} />)
}

function LegacyAdoptPrompt(props: { model: AppModel; tasks: readonly Leftover[] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clean = async () => {
    setBusy(true)
    setError(null)
    try {
      /* act-ok: 3 adopt dialog has busy */
      const { taskId } = await props.model.client.request<{ taskId: string }>("worktree.legacyCleanup", {
        title: tc("tasks", "confirm.legacyAdoptSessionTitle"),
        prompt: prompt(props.tasks),
      })
      closeDialog()
      props.model.selectWhenListed(taskId)
    } catch (err) {
      setError(tc("tasks", "confirm.legacyAdoptFailed", { message: requestErrorText(err) }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <DialogShell title={tc("tasks", "confirm.legacyAdoptTitle", { count: props.tasks.length })}>
      <div className={DIALOG_BODY}>
        <p className="text-muted-foreground whitespace-pre-wrap">
          {tc("tasks", "confirm.legacyAdoptBody", { list: summary(props.tasks) })}
        </p>
        <ErrorLine>{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button
            onClick={() => {
              dismiss()
              closeDialog()
            }}
          >
            {tc("tasks", "confirm.legacyAdoptNever")}
          </Button>
          <Button onClick={closeDialog}>{tc("tasks", "confirm.legacyAdoptLater")}</Button>
          <Button tone="primary" busy={busy} autoFocus onClick={() => void clean()}>
            {tc("tasks", "confirm.legacyAdoptClean")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}
