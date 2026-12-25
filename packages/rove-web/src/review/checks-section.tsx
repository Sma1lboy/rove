import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark, type MarkName } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { recall, remember, replyAge, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { PANE_HINT, PANE_INSET, PANE_LOG, PaneLine, PaneSection } from "../ui/shell/pane.tsx"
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
  mostUrgent,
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
  const [read, setRead] = useState<ReadonlySet<string>>(new Set())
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
    setRead((cur) => new Set(cur.has(key) ? [...cur].filter((one) => one !== key) : [...cur, key]))
    if (read.has(key)) return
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
  const pendingCount = counts?.pending ?? 0

  useEffect(() => {
    if (pendingCount === 0) return
    return everyVisible(1_000, () => setNow(Date.now()))
  }, [pendingCount])

  const refreshButton = (
    <Button
      variant="icon"
      aria-label={t("files.checks.refresh")}
      title={t("files.checks.refresh")}
      disabled={stale}
      onClick={() => {
        setStale(true)
        setRefresh((n) => n + 1)
      }}
    >
      <Icon name="refresh" />
    </Button>
  )

  if (!reply) return <Pending rows={1} row="h-7" className={PANE_INSET} />
  if (reply.outcome !== "ok" || !counts || reply.total === 0) {
    const none = reply.outcome === "none" || reply.outcome === "ok"
    return (
      <div className={staleClass(stale)} aria-busy={stale || undefined}>
        <PaneSection
          title={
            <span className="min-w-0 wrap-anywhere">
              {none
                ? t("files.checks.none")
                : t("files.checks.unavailable", { detail: reply.outcome === "unavailable" ? reply.detail : "" })}
            </span>
          }
          tools={refreshButton}
        />
      </div>
    )
  }

  const summary = t("files.checks.summary", { pass: counts.pass + counts.skipped, total: reply.total })
  const merge = mergeParts(reply).map((part) => ({ text: t(part.key), tone: part.tone }))
  const states = [
    ...(counts.fail > 0
      ? [{ text: t("files.checks.failed", { count: counts.fail }), tone: "attention" as const }]
      : []),
    ...(counts.pending > 0
      ? [{ text: t("files.checks.running", { count: counts.pending }), tone: "warning" as const }]
      : []),
    ...merge,
  ]
  const top = mostUrgent(states)
  const rest = merge.filter((part) => part !== top)
  const expanded = open ?? (counts.fail > 0 || counts.pending > 0)
  return (
    <div className={staleClass(stale)} aria-busy={stale || undefined}>
      <PaneSection
        open={expanded}
        onToggle={() => setOpen(!expanded)}
        tools={refreshButton}
        hint={[summary, ...states.map((state) => state.text)].join(" · ")}
        title={
          <>
            <span className="flex-none">{summary}</span>
            {top && <span className={`min-w-0 truncate ${TONE[top.tone]}`}>{top.text}</span>}
          </>
        }
      >
        {rest.length > 0 && (
          <p className={`${PANE_HINT} flex flex-wrap gap-x-2`}>
            {rest.map((part) => (
              <span key={part.text} className={TONE[part.tone]}>
                {part.text}
              </span>
            ))}
          </p>
        )}
        {reply.checks.map((check) => {
          const { glyph, tone } = GLYPH[check.state]
          const key = `${check.runId}:${check.name}`
          const log = logs[key]
          const shown = read.has(key)
          const readable = check.state === "fail" && !!check.runId
          return (
            <div key={`${check.name}:${check.url}`} className="flex flex-col">
              <PaneLine
                lead={
                  <span className={`grid ${TONE[tone]}`}>
                    <Mark is={glyph} />
                  </span>
                }
                text={check.name}
                hint={readable ? `${check.name}: ${t("files.checks.log")}` : check.name}
                note={checkTiming(check, now) || undefined}
                open={readable ? shown : undefined}
                onPress={readable ? () => showLog(check) : undefined}
              />
              <Fold open={shown}>
                {log && (
                  <pre className={PANE_LOG}>{log.state === "loading" ? <Pending rows={2} row="h-4" /> : log.text}</pre>
                )}
              </Fold>
            </div>
          )
        })}
        {reply.total > reply.checks.length && (
          <p className={PANE_HINT}>{t("files.checks.more", { count: reply.total - reply.checks.length })}</p>
        )}
      </PaneSection>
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
