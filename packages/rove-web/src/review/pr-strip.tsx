import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { type PhoneAction, PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { PENDING_BLOCK } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { codeHost } from "../lib/code-home.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../new-session/engine-prefill.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { fixChecksFlow, landFlow } from "../sessions/task-flows.tsx"
import { tc } from "../shell/tui-copy.ts"
import { menu } from "../ui.ts"
import { PHONE_ACTION_ROW } from "../ui/phone/phone.tsx"
import { mergePrFlow } from "./merge-pr.tsx"
import { type PrAction, asksForPr, prActions } from "./pr-strip.ts"

const PR_READ_MS = 30_000

const label: Record<PrAction, (task: TaskRow) => string> = {
  commit: () => t("files.stripCommit"),
  createPR: () => t("files.stripCreate"),
  conflicts: () => t("files.stripConflicts"),
  fixCI: () => tc("tasks", "menu.fixChecks"),
  comments: () => t("files.stripComments"),
  land: (task) => (codeHost(task) ? t("taskops.publishButton") : tc("tasks", "menu.land")),
  merge: () => t("mergePr.button"),
  archive: () => t("files.stripArchive"),
}

function act(model: AppModel, task: TaskRow, action: PrAction): Promise<void> {
  if (action === "archive") return archiveFlow(model, task)
  if (action === "land") return landFlow(model, task)
  if (action === "merge") return Promise.resolve(mergePrFlow(model, task))
  if (action === "fixCI") return fixChecksFlow(model, task.id)
  return askAgent(model, task.id, action)
}

function phoneActions(
  task: TaskRow,
  actions: readonly PrAction[],
  busy: PrAction | null,
  run: (action: PrAction) => void,
): PhoneAction[] {
  const [first, ...rest] = actions
  if (!first) return []
  const disabled = busy !== null
  const button = (action: PrAction): PhoneAction => ({
    label: action === "land" && !codeHost(task) ? tc("worktrees", "land.button") : label[action](task),
    ...(busy === action ? { busy: true } : {}),
    disabled,
    onClick: () => run(action),
  })
  const items = rest.map((action) => ({ label: label[action](task), run: () => run(action) }))
  const more: PhoneAction = {
    label: t("menu.more"),
    glyph: <Mark is="more" />,
    disabled,
    onClick: () => menu.set({ x: 0, y: 0, items, fromKeyboard: true }),
  }
  const others = rest.length > 1 ? [more] : rest.map(button)
  return [...others, { ...button(first), tone: "accent" }]
}

export function PrStrip({ model, task, narrow = false }: { model: AppModel; task: TaskRow; narrow?: boolean }) {
  const [busyAction, setBusyAction] = useState<PrAction | null>(null)
  const asks = asksForPr(task)
  const read = useRemembered<{ readonly pr: unknown }>(
    model,
    "pr.check",
    asks ? { taskId: task.id, branch: task.branch } : null,
    {
      poll: PR_READ_MS,
    },
  )
  const prRead = read.failed || (read.value !== undefined && !read.stale && !read.value.pr)
  const actions = prActions(task, prRead)
  const reading = asks && !prRead
  if (actions.length === 0 && !reading) return null
  const run = (action: PrAction) => {
    if (busyAction !== null) return
    setBusyAction(action)
    void act(model, task, action).finally(() => setBusyAction((cur) => (cur === action ? null : cur)))
  }
  if (narrow)
    return (
      <div className={PHONE_ACTION_ROW}>
        {actions.length > 0 ? (
          <PhoneActions actions={phoneActions(task, actions, busyAction, run)} />
        ) : (
          <span className={`h-13 flex-1 ${PENDING_BLOCK}`} aria-hidden="true" />
        )}
      </div>
    )
  return (
    <div className="flex flex-wrap justify-end gap-1.5 px-2 pb-2 font-sans text-meta whitespace-nowrap">
      {reading && <span className={`h-7 w-24 touch:h-10 ${PENDING_BLOCK}`} aria-hidden="true" />}
      {actions.map((action) => (
        <Button
          key={action}
          size="sm"
          className="min-h-7 gap-1.5"
          disabled={busyAction !== null}
          onClick={() => run(action)}
        >
          {label[action](task)}
          {busyAction === action && <Dots />}
        </Button>
      ))}
    </div>
  )
}
