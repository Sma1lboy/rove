import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { type PhoneAction, PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { PENDING_BLOCK } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../new-session/engine-prefill.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { fixChecksFlow, landFlow } from "../sessions/task-flows.tsx"
import { tc } from "../shell/tui-copy.ts"
import { menu } from "../ui.ts"
import { PHONE_ACTION_ROW } from "../ui/phone/phone.tsx"
import { codeHost } from "./code-home.ts"
import { mergePrFlow } from "./merge-pr.tsx"
import { type PrAction, asksForPr, prActions, prWait } from "./pr-strip.ts"

const PR_READ_MS = 30_000

const label: Record<PrAction, (task: TaskRow) => string> = {
  commit: () => t("files.stripCommit"),
  createPR: () => t("files.stripCreate"),
  conflicts: () => t("files.stripConflicts"),
  fixCI: () => tc("tasks", "menu.fixChecks"),
  comments: () => t("files.stripComments"),
  behind: () => t("files.stripBehind"),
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

const NEEDS_GITHUB: ReadonlySet<string> = new Set(["stale", "draft", "review", "noChecks", "unstable", "blocked"])

function WaitLine({ task, className }: { task: TaskRow; className: string }) {
  const wait = prWait(task)
  if (!wait) return null
  return (
    <p
      key={wait}
      className={`m-0 min-w-0 px-1 font-sans text-meta whitespace-normal text-muted-foreground motion-safe:animate-fade-in ${className}`}
    >
      {t(`files.wait.${wait}`, { base: task.pr?.baseRef ?? "?" })}
      {NEEDS_GITHUB.has(wait) && task.pr?.url && (
        <>
          {" "}
          <a href={task.pr.url} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">
            {t("files.wait.open")}
          </a>
        </>
      )}
    </p>
  )
}

export function PrStrip({
  model,
  task,
  narrow = false,
  why = false,
}: { model: AppModel; task: TaskRow; narrow?: boolean; why?: boolean }) {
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
  const waits = why && prWait(task) !== null
  if (actions.length === 0 && !reading && !waits) return null
  const run = (action: PrAction) => {
    if (busyAction !== null) return
    setBusyAction(action)
    void act(model, task, action).finally(() => setBusyAction((cur) => (cur === action ? null : cur)))
  }
  if (narrow)
    return (
      <div className={`${PHONE_ACTION_ROW} flex-col gap-2`}>
        {waits && <WaitLine task={task} className="pointer-events-auto" />}
        {actions.length > 0 ? (
          <PhoneActions actions={phoneActions(task, actions, busyAction, run)} />
        ) : (
          reading && <span className={`h-13 flex-none ${PENDING_BLOCK}`} aria-hidden="true" />
        )}
      </div>
    )
  return (
    <div className="flex flex-wrap justify-end gap-1.5 px-2 pb-2 font-sans text-meta whitespace-nowrap">
      {waits && <WaitLine task={task} className="flex-1 basis-48 self-center" />}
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
