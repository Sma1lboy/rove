import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { duration } from "./checks-data.ts"
import { everyVisible } from "./every-visible.ts"
import { t, useLocale } from "./i18n/index.ts"
import { compactAge } from "./inbox.ts"
import type { AppModel } from "./model.ts"
import { requestErrorText } from "./request-error.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { CK, CK_AGE, CK_GLYPH, CK_HEAD, CK_LOG, CK_NAME, CK_ROW } from "./ui/checks.ts"
import { Chevron } from "./ui/chevron.tsx"
import { Mark, type MarkName } from "./ui/glyph.tsx"
import { Fold } from "./ui/motion.tsx"
import { TONE, type Tone } from "./ui/tone.ts"

type Status = "running" | "completed" | "failed" | "stopped" | "ended"

export interface BackgroundRow {
  readonly id: string
  readonly command: string
  readonly startedAt: number
  readonly status: Status
  readonly endedAt?: number
  readonly exitCode?: number
}

const LIST_MS = 3000
const OUTPUT_MS = 1000

const GLYPH: Record<Status, { glyph: MarkName; tone: Tone }> = {
  running: { glyph: "dot", tone: "warning" },
  completed: { glyph: "check", tone: "success" },
  failed: { glyph: "x", tone: "attention" },
  stopped: { glyph: "minus", tone: "muted" },
  ended: { glyph: "minus", tone: "muted" },
}

function useBackground(model: AppModel, taskId: string): [readonly BackgroundRow[], () => void] {
  const [rows, setRows] = useState<readonly BackgroundRow[]>([])
  const [nonce, setNonce] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: nonce is a refetch trigger.
  useEffect(() => {
    let live = true
    const read = () =>
      model.client.request<{ commands: BackgroundRow[] }>("background.list", { taskId }).then(
        (res) =>
          live && setRows((prev) => (JSON.stringify(prev) === JSON.stringify(res.commands) ? prev : res.commands)),
        () => {},
      )
    void read()
    const stop = everyVisible(LIST_MS, () => void read())
    return () => {
      live = false
      stop()
    }
  }, [model, taskId, nonce])
  return [rows, () => setNonce((n) => n + 1)]
}

function Output({
  model,
  taskId,
  row,
  live: shown,
}: { model: AppModel; taskId: string; row: BackgroundRow; live: boolean }) {
  const [out, setOut] = useState<{ text: string; truncated: boolean } | null>(null)
  const pre = useRef<HTMLPreElement>(null)
  const pinned = useRef(true)
  const running = shown && row.status === "running"
  useEffect(() => {
    let live = true
    const read = () =>
      model.client.request<{ text: string; truncated: boolean }>("background.output", { taskId, id: row.id }).then(
        (res) => live && setOut((prev) => (prev?.text === res.text ? prev : res)),
        () => {},
      )
    void read()
    const stop = running ? everyVisible(OUTPUT_MS, () => void read()) : undefined
    return () => {
      live = false
      stop?.()
    }
  }, [model, taskId, row.id, running])
  // biome-ignore lint/correctness/useExhaustiveDependencies: new output is what moves the scroll.
  useLayoutEffect(() => {
    if (pinned.current && pre.current) pre.current.scrollTop = pre.current.scrollHeight
  }, [out])
  return (
    <pre
      ref={pre}
      className={CK_LOG}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
      }}
    >
      {out === null ? t("files.checks.loading") : out.text === "" ? t("files.background.noOutput") : null}
      {out?.truncated && <span className="text-subtle">{"…\n"}</span>}
      {out?.text}
    </pre>
  )
}

function timing(row: BackgroundRow, now: number): string {
  if (row.status === "running") return duration(Math.max(0, now - row.startedAt))
  const state =
    row.status === "failed"
      ? row.exitCode === undefined
        ? t("files.background.ended")
        : t("files.background.exit", { code: row.exitCode })
      : t(`files.background.${row.status}`)
  return row.endedAt ? `${state} · ${t("files.checks.finishedAgo", { age: compactAge(now - row.endedAt) })}` : state
}

export function BackgroundSection({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const taskId = task.id
  const [rows, refresh] = useBackground(model, taskId)
  const [open, setOpen] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set())
  const [now, setNow] = useState(Date.now)
  const anyRunning = rows.some((row) => row.status === "running")
  useEffect(() => (anyRunning ? everyVisible(1000, () => setNow(Date.now())) : setNow(Date.now())), [anyRunning])
  if (rows.length === 0) return null

  const toggle = (id: string) => setOpen((cur) => new Map(cur).set(id, !cur.get(id)))
  const stop = (id: string) => {
    setStopping((cur) => new Set(cur).add(id))
    model.client
      .request("background.stop", { taskId, id })
      .catch((err) => toast(requestErrorText(err), "error"))
      .then(() => {
        refresh()
        setStopping((cur) => new Set([...cur].filter((x) => x !== id)))
      })
  }

  return (
    <div className={CK} onKeyDown={(e) => e.stopPropagation()}>
      <div className={CK_HEAD}>
        <span className="flex-1 text-muted">{t("files.background.title")}</span>
      </div>
      {rows.map((row) => {
        const { glyph, tone } = GLYPH[row.status]
        const shown = open.get(row.id) === true
        return (
          <div key={row.id} className="flex animate-fade-in flex-col gap-0.5 motion-reduce:animate-none">
            <div className={CK_ROW}>
              <span
                className={`${CK_GLYPH} ${TONE[tone]} ${row.status === "running" ? "animate-mark-pulse motion-reduce:animate-none" : ""}`}
              >
                <Mark is={glyph} />
              </span>
              <Button
                variant="row"
                className={`${CK_NAME} flex items-baseline gap-1.5 text-left text-ink`}
                title={row.command}
                aria-expanded={shown}
                onClick={() => toggle(row.id)}
              >
                <Chevron right={!shown} />
                <span className="min-w-0 truncate">{row.command}</span>
              </Button>
              <span className={CK_AGE}>{timing(row, now)}</span>
              {row.status === "running" && (
                <Button
                  hit="tight"
                  className="flex-none whitespace-nowrap"
                  disabled={stopping.has(row.id)}
                  onClick={() => stop(row.id)}
                >
                  {t("files.background.stop")}
                </Button>
              )}
            </div>
            <Fold open={shown}>
              {open.has(row.id) && <Output model={model} taskId={taskId} row={row} live={shown} />}
            </Fold>
          </div>
        )
      })}
    </div>
  )
}
