import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark, type MarkName } from "@sma1lboy/rove-ui/glyph.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { recall, remember, replyAge, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { CK, CK_AGE, CK_GLYPH, CK_HEAD, CK_LOG, CK_NAME, CK_ROW, CK_TOGGLE } from "../ui/review/checks.ts"
import { TONE, type Tone } from "../ui/status/tone.ts"
import { AutoFixLine } from "./auto-fix-line.tsx"
import {
  type CheckRow,
  type CheckState,
  type ChecksReply,
  type LogReply,
  checkCounts,
  checkTiming,
  hasChecks,
  mergeParts,
} from "./checks-data.ts"

const GLYPH: Record<CheckState, { glyph: MarkName; tone: Tone }> = {
  pass: { glyph: "check", tone: "success" },
  fail: { glyph: "x", tone: "attention" },
  pending: { glyph: "dot", tone: "warning" },
  skipped: { glyph: "minus", tone: "muted" },
}

type LogView = { state: "loading" } | { state: "text"; text: string } | { state: "note"; text: string }

const CHECKS_FRESH_MS = 10_000

function Checks({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const pr = task.pr
  const taskId = task.id
  const [reply, setReply] = useState<ChecksReply | null>(
    () => recall<ChecksReply>(model, "pr.checks", { taskId }).value ?? null,
  )
  const [stale, setStale] = useState(() => {
    const hit = recall<ChecksReply>(model, "pr.checks", { taskId })
    if (hit.value === undefined) return false
    if (hit.kept) return true
    const age = replyAge(model, "pr.checks", { taskId })
    return age === null || age >= CHECKS_FRESH_MS
  })
  const [open, setOpen] = useState<boolean | null>(null)
  const [logs, setLogs] = useState<Readonly<Record<string, LogView>>>({})
  const [refresh, setRefresh] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const signature = `${pr?.number}:${pr?.checkState}:${pr?.mergeable}:${pr?.reviewDecision}`

  // biome-ignore lint/correctness/useExhaustiveDependencies: signature and refresh are triggers the body doesn't read
  useEffect(() => {
    let live = true
    const params = { taskId }
    const req =
      refresh > 0
        ? model.client
            .request<ChecksReply>("pr.checks", { ...params, fresh: true })
            .then((next) => remember(model, "pr.checks", params, next))
        : requestRemembered<ChecksReply>(model, "pr.checks", params, { freshMs: CHECKS_FRESH_MS })
    req.then(
      (next) => {
        if (!live) return
        setReply(next)
        setNow(Date.now())
        setStale(false)
      },
      (err) => {
        if (!live) return
        const msg = err instanceof Error ? err.message : String(err)
        setReply((cur) => {
          if (cur?.outcome === "ok") {
            toast(msg, "error")
            return cur
          }
          return { outcome: "unavailable", detail: msg }
        })
        setStale(false)
      },
    )
    return () => {
      live = false
    }
  }, [model, taskId, signature, refresh])

  const showLog = (check: CheckRow) => {
    const key = `${check.runId}:${check.name}`
    if (logs[key]) {
      setLogs(({ [key]: _, ...rest }) => rest)
      return
    }
    setLogs((cur) => ({ ...cur, [key]: { state: "loading" } }))
    model.client
      .request<LogReply>("pr.checkLog", { taskId, runId: check.runId, job: check.name })
      .then(
        (res): LogView =>
          res.outcome === "ok"
            ? { state: "text", text: res.tail }
            : res.outcome === "none"
              ? { state: "note", text: t("files.checks.noLog") }
              : { state: "note", text: t("files.checks.logUnavailable", { detail: res.detail }) },
      )
      .catch(
        (err): LogView => ({
          state: "note",
          text: t("files.checks.logUnavailable", { detail: err instanceof Error ? err.message : String(err) }),
        }),
      )
      .then((view) => setLogs((cur) => (key in cur ? { ...cur, [key]: view } : cur)))
  }

  const counts = useMemo(() => (reply?.outcome === "ok" ? checkCounts(reply.checks) : null), [reply])
  const merge = useMemo(() => (reply?.outcome === "ok" ? mergeParts(reply) : []), [reply])
  const pendingCount = counts?.pending ?? 0

  useEffect(() => {
    if (pendingCount === 0) return
    return everyVisible(1_000, () => setNow(Date.now()))
  }, [pendingCount])

  const refreshButton = (
    <Button
      hit="tight"
      className="flex-none whitespace-nowrap"
      disabled={stale}
      onClick={() => {
        setStale(true)
        setRefresh((n) => n + 1)
      }}
    >
      {t("files.checks.refresh")}
    </Button>
  )

  if (!reply) return <Pending rows={1} row="h-6" className={CK} />
  const shell = `${CK} ${staleClass(stale)}`
  if (reply.outcome !== "ok" || !counts) {
    return (
      <div className={shell} aria-busy={stale || undefined}>
        <div className={CK_HEAD}>
          <span className="min-w-0 flex-1 text-muted-foreground wrap-anywhere">
            {reply.outcome === "none"
              ? t("files.checks.none")
              : t("files.checks.unavailable", { detail: reply.outcome === "unavailable" ? reply.detail : "" })}
          </span>
          {refreshButton}
        </div>
      </div>
    )
  }

  const expanded = open ?? (counts.fail > 0 || counts.pending > 0)
  return (
    <div className={shell} aria-busy={stale || undefined}>
      <div className={CK_HEAD}>
        <Button
          variant="row"
          className={CK_TOGGLE}
          aria-expanded={expanded}
          disabled={reply.total === 0}
          onClick={() => setOpen(!expanded)}
        >
          {reply.total > 0 && <Chevron right={!expanded} />}
          <span>
            {reply.total === 0
              ? t("files.checks.none")
              : t("files.checks.summary", { pass: counts.pass + counts.skipped, total: reply.total })}
          </span>
          {counts.fail > 0 && (
            <span className={TONE.attention}>{t("files.checks.failed", { count: counts.fail })}</span>
          )}
          {counts.pending > 0 && (
            <span className={TONE.warning}>{t("files.checks.running", { count: counts.pending })}</span>
          )}
          {merge.map((part) => (
            <span key={part.key} className={TONE[part.tone]}>
              {t(part.key)}
            </span>
          ))}
        </Button>
        {refreshButton}
      </div>
      {expanded &&
        reply.checks.map((check) => {
          const { glyph, tone } = GLYPH[check.state]
          const timing = checkTiming(check, now)
          const key = `${check.runId}:${check.name}`
          const log = logs[key]
          return (
            <div key={`${check.name}:${check.url}`} className="flex flex-col gap-0.5">
              <div className={CK_ROW}>
                <span className={`${CK_GLYPH} ${TONE[tone]}`}>
                  <Mark is={glyph} />
                </span>
                <span className={CK_NAME} title={check.name}>
                  {check.name}
                </span>
                {timing && <span className={CK_AGE}>{t(timing.key, timing.vars)}</span>}
                {check.state === "fail" && check.runId && (
                  <Button hit="tight" className="flex-none whitespace-nowrap" onClick={() => showLog(check)}>
                    {log ? t("files.checks.hideLog") : t("files.checks.log")}
                  </Button>
                )}
              </div>
              {log && (
                <pre className={CK_LOG}>{log.state === "loading" ? <Pending rows={2} row="h-4" /> : log.text}</pre>
              )}
            </div>
          )
        })}
      {expanded && reply.total > reply.checks.length && (
        <span className="pl-4 text-subtle">{t("files.checks.more", { count: reply.total - reply.checks.length })}</span>
      )}
    </div>
  )
}

export function ChecksSection({ model, task }: { model: AppModel; task: TaskRow }) {
  if (!hasChecks(task)) return null
  return (
    <div onKeyDown={(e) => e.stopPropagation()}>
      <Checks model={model} task={task} />
      {!task.workspaceOn && <AutoFixLine model={model} task={task} />}
    </div>
  )
}
