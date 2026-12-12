import { useState } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { workerErrorBadge } from "./bot-working.tsx"
import { type WorkerLiveMap, isBot, isLivingWorker, isWorkerRunning, isWorkerWaiting, workerPrNumber } from "./bots.ts"
import { headlessLive } from "./headless-live.ts"
import { t, tFrom, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { page } from "./ui.ts"
import { BOT_AVATAR_ROW, BOT_LINE_ROW, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Fold, Swap } from "./ui/motion.tsx"

const copy = {
  en: {
    title: "Delegated work",
    needs: "Needs attention",
    reports: "Reports",
    empty: "No reports or issues to review.",
  },
  zh: { title: "委派任务", needs: "待处理", reports: "回报", empty: "暂无回报或待处理事项。" },
}

function workerOwners(tasks: readonly TaskRow[]) {
  const owners = new Map<string, TaskRow>()
  for (const task of tasks) if (isBot(task)) owners.set(task.id, task)
  for (let changed = true; changed; ) {
    changed = false
    for (const task of tasks) {
      if (owners.has(task.id)) continue
      const { parentTaskId: parent, dispatcherTaskId: dispatcher } = task
      const owner = owners.get(parent ?? dispatcher ?? "")
      if (!owner || (dispatcher && owners.get(dispatcher) !== owner)) continue
      owners.set(task.id, owner)
      changed = true
    }
  }
  return owners
}

function delegatedWork(payload: TasksPayload, live: WorkerLiveMap) {
  const tasks = payload.tasks.filter((row) => !row.archived && !row.deleting && !row.machine && !row.routine)
  const owners = workerOwners(tasks)
  const gates = payload.gates?.filter((gate) => gate.status === "open") ?? []
  const missing = new Map(
    payload.attention.filter((a) => a.state === "report_missing" && !a.later).map((a) => [a.taskId, a]),
  )
  return tasks
    .flatMap((row) => {
      const bot = owners.get(row.id)
      if (!bot || isBot(row) || row.status === "canceled" || row.noWorktree || isWorkerRunning(row, live)) return []
      const status = row.rowStatus
      const tab =
        status &&
        Object.entries(row.tabStatus ?? {}).find(
          ([, current]) =>
            current.kind === status.kind && current.reason === status.reason && current.since === status.since,
        )?.[0]
      const living = isLivingWorker(row)
      const error = living && workerErrorBadge(row, live)
      const waiting =
        living &&
        isWorkerWaiting(row) &&
        !gates.some((gate) => gate.taskId === row.id && (!tab || !gate.tabId || gate.tabId === tab))
      const absent = missing.get(row.id)
      const issue =
        error ||
        (waiting || absent
          ? { label: t(waiting ? "inbox.state.needsInput" : "inbox.state.reportMissing"), tone: "text-warning" }
          : null)
      const report = !absent && row.report?.summary.trim() ? row.report : null
      if (!issue && !report) return []
      return [
        {
          bot,
          row,
          issue,
          report,
          tab: error || waiting ? tab : absent?.tabId,
          at: issue ? (absent?.at ?? row.rowStatus?.since ?? 0) : Date.parse(report?.at ?? "") || 0,
        },
      ]
    })
    .sort((a, b) => Number(!!b.issue) - Number(!!a.issue) || b.at - a.at)
}

export function BotWork({ model, payload }: { model: AppModel; payload: TasksPayload }) {
  const [open, setOpen] = useState(false)
  const locale = useLocale()
  const items = delegatedWork(payload, useStore(headlessLive))
  if (!items.length && !open) return null
  const needs = items.filter((item) => item.issue).length
  const reports = items.filter((item) => item.report).length
  const title = tFrom(copy, "title")
  return (
    <section aria-label={title} className="mt-3">
      <Button
        variant="row"
        className={`${BOT_LINE_ROW} flex-wrap text-meta touch:min-h-10`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron right={!open} />
        <strong>{title}</strong>
        {needs > 0 && (
          <Swap on={needs} className="text-warning">
            {tFrom(copy, "needs")} {needs}
          </Swap>
        )}
        {reports > 0 && (
          <Swap on={reports} className="text-muted">
            {tFrom(copy, "reports")} {reports}
          </Swap>
        )}
      </Button>
      <Fold open={open}>
        {!items.length && <output className="block py-3 text-muted">{tFrom(copy, "empty")}</output>}
        {items.map(({ bot, row, issue, report, tab }) => {
          const pr = workerPrNumber(row)
          const at = report && new Date(report.at)
          return (
            <Button
              key={row.id}
              variant="row"
              className={`${BOT_LINE_ROW} w-full gap-3 rounded-sm py-3 hover:bg-hover active:scale-99 motion-reduce:active:scale-none motion-safe:animate-blur-in`}
              onClick={() => {
                page.set(null)
                model.select(row.id, tab)
              }}
            >
              <BotAvatar task={bot} className={BOT_AVATAR_ROW} />
              <span className={`${BOT_ROW_TEXT} gap-1 wrap-anywhere`}>
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <strong>{bot.label}</strong>
                  <span>{row.label}</span>
                  {pr !== undefined && <span className="text-meta text-muted">#{pr}</span>}
                  {issue && <span className={`text-meta ${issue.tone}`}>{issue.label}</span>}
                </span>
                {report && (
                  <span className="text-meta text-muted">
                    {at && Number.isFinite(at.getTime()) && (
                      <time className="mr-2 text-subtle" dateTime={report.at}>
                        {at.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                    )}
                    {report.summary}
                  </span>
                )}
              </span>
              <Chevron right className="text-subtle" />
            </Button>
          )
        })}
      </Fold>
    </section>
  )
}
