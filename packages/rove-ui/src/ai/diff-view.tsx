import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react"
import { cn } from "../cn"
import { Icon, type IconName } from "../icon"
import { iconButton } from "../recipes"
import { CODE_HEAD, CODE_LABEL, CODE_TEXT, CODE_TONE, FADE_RIGHT, useMoreRight } from "./code-block"
import { tokenize } from "./code-tokens"
import { AI_BLOCK, AI_FOCUS, AI_TINT, CopyButton } from "./copy-button"
import { type DiffRow, diffLines, diffStat, foldSame, parsePatch, splitPairs } from "./diff-lines"

export type DiffMode = "unified" | "split"
export type DiffVerdict = "kept" | "undone"

const SPLIT_FROM = 560
const SQUARES = [0, 1, 2, 3, 4] as const
const ROW_FILL = {
  same: "",
  add: "bg-[color-mix(in_oklab,var(--success)_12%,var(--control))]",
  del: "bg-[color-mix(in_oklab,var(--destructive)_12%,var(--control))]",
  hunk: "bg-foreground/4 text-subtle-foreground",
} as const
const MARK_FILL = {
  add: "bg-[color-mix(in_oklab,var(--success)_30%,var(--control))]",
  del: "bg-[color-mix(in_oklab,var(--destructive)_28%,var(--control))]",
} as const
const MARK_START = "rounded-l-[calc(var(--radius-item)/3)]"
const MARK_END = "rounded-r-[calc(var(--radius-item)/3)]"
const SIGN = { same: "", add: "+", del: "−", hunk: "" } as const
const SIGN_TONE = { same: "", add: AI_TINT.success, del: AI_TINT.danger, hunk: "" } as const
const NUMBER = "w-(--gutter) flex-none pl-4 text-right text-subtle-foreground tabular-nums select-none"
const MARKER = "w-5 flex-none text-center select-none"
const GAP_ROW = `flex min-h-7 w-full cursor-pointer items-center gap-2 border-none bg-foreground/4 px-4 text-left font-sans text-meta text-subtle-foreground transition-colors duration-120 ease-out hover:bg-foreground/8 hover:text-foreground motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-2!`

export function DiffStat({
  added,
  removed,
  bar = true,
  label = (plus, minus) => `${plus} added, ${minus} removed`,
  className,
}: {
  added: number
  removed: number
  bar?: boolean
  label?: (added: number, removed: number) => string
  className?: string
}) {
  const total = added + removed
  const share = (n: number) => (n ? Math.max(1, Math.round((n / total) * SQUARES.length)) : 0)
  const green = share(added)
  const red = Math.min(share(removed), SQUARES.length - green)
  return (
    <span
      role="img"
      aria-label={label(added, removed)}
      className={cn("inline-flex flex-none items-center gap-1 font-mono text-meta tabular-nums", className)}
    >
      <span className={added ? AI_TINT.success : "text-subtle-foreground"}>+{added}</span>
      <span className={removed ? AI_TINT.danger : "text-subtle-foreground"}>−{removed}</span>
      {bar && (
        <span className="ml-0.5 inline-flex gap-px">
          {SQUARES.map((i) => (
            <i
              key={i}
              className={cn(
                "block size-2 rounded-[calc(var(--radius-item)/5)] transition-colors duration-180 ease-out motion-reduce:transition-none",
                i < green ? "bg-success" : i < green + red ? "bg-destructive" : "bg-foreground/12",
              )}
            />
          ))}
        </span>
      )}
    </span>
  )
}

const VERDICT = `inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-control border-none px-2 font-sans text-meta font-medium transition-[color,background-color,scale] duration-120 ease-out active:scale-96 motion-reduce:transition-none motion-reduce:active:scale-none touch:min-h-10 touch:px-3 ${AI_FOCUS}`
const VERDICT_OFF = "bg-transparent text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
const VERDICT_ON = {
  kept: `bg-[color-mix(in_oklab,var(--success)_16%,transparent)] hover:bg-[color-mix(in_oklab,var(--success)_22%,transparent)] ${AI_TINT.success}`,
  undone: `bg-[color-mix(in_oklab,var(--destructive)_14%,transparent)] hover:bg-[color-mix(in_oklab,var(--destructive)_20%,transparent)] ${AI_TINT.danger}`,
} as const

const isChange = (chunk: { readonly gap: boolean; readonly rows: readonly DiffRow[] }) =>
  !chunk.gap && chunk.rows.some((row) => row.kind === "add" || row.kind === "del")

function useUnder(ref: RefObject<HTMLElement | null>, width: number): boolean {
  const [under, setUnder] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver !== "function") return
    const watch = new ResizeObserver(([entry]) => setUnder((entry?.contentRect.width ?? width) < width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [ref, width])
  return under
}

function LineCode({ row, language }: { row: DiffRow; language: string }) {
  const tokens = tokenize(row.text, language)[0] ?? []
  const mark = row.kind === "add" || row.kind === "del" ? row.mark : undefined
  const fill = row.kind === "add" || row.kind === "del" ? MARK_FILL[row.kind] : ""
  const parts: ReactNode[] = []
  let at = 0
  for (const [kind, text] of tokens) {
    const cuts = mark ? [mark[0] - at, mark[1] - at].filter((cut) => cut > 0 && cut < text.length) : []
    let from = 0
    for (const cut of [...cuts, text.length]) {
      const inside = !!mark && mark[1] > mark[0] && at + from >= mark[0] && at + cut <= mark[1]
      parts.push(
        <span
          key={`${at}-${from}`}
          className={cn(
            CODE_TONE[kind],
            inside && fill,
            inside && at + from === mark[0] && MARK_START,
            inside && at + cut === mark[1] && MARK_END,
          )}
        >
          {text.slice(from, cut)}
        </span>,
      )
      from = cut
    }
    at += text.length
  }
  return parts.length ? parts : " "
}

function Line({ row, language, wrap }: { row: DiffRow; language: string; wrap: boolean }) {
  return (
    <>
      <span className={cn(MARKER, SIGN_TONE[row.kind])} aria-hidden="true">
        {SIGN[row.kind]}
      </span>
      <span className={cn("min-w-0 flex-1 pr-4", wrap ? "whitespace-pre-wrap wrap-anywhere" : "whitespace-pre")}>
        <LineCode row={row} language={language} />
      </span>
    </>
  )
}

function UnifiedRow({ row, language, one }: { row: DiffRow; language: string; one: boolean }) {
  if (row.kind === "hunk") return <div className={cn("px-4 py-1", ROW_FILL.hunk)}>{row.text}</div>
  return (
    <div className={cn("flex min-h-[1.6em]", ROW_FILL[row.kind])} data-diff={row.kind}>
      {!(one && row.kind === "add") && <span className={NUMBER}>{row.kind === "add" ? "" : row.old}</span>}
      {!(one && row.kind === "del") && <span className={NUMBER}>{row.kind === "del" ? "" : row.new}</span>}
      <Line row={row} language={language} wrap={false} />
    </div>
  )
}

function SplitSide({ row, side, language }: { row: DiffRow | undefined; side: "old" | "new"; language: string }) {
  if (!row) return <div className="bg-foreground/4" />
  if (row.kind === "hunk") return null
  return (
    <div className={cn("flex min-h-[1.6em] min-w-0", ROW_FILL[row.kind])} data-diff={row.kind}>
      <span className={NUMBER}>
        {side === "old" ? (row.kind === "add" ? "" : row.old) : row.kind === "del" ? "" : row.new}
      </span>
      <Line row={row} language={language} wrap />
    </div>
  )
}

function Rows({
  rows,
  split,
  language,
  one,
}: {
  rows: readonly DiffRow[]
  split: boolean
  language: string
  one: boolean
}) {
  if (!split)
    return rows.map((row, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: rows of one diff never reorder
      <UnifiedRow key={i} row={row} language={language} one={one} />
    ))
  return splitPairs(rows).map(({ left, right }, i) =>
    left?.kind === "hunk" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: rows of one diff never reorder
      <div key={i} className={cn("col-span-2 px-4 py-1", ROW_FILL.hunk)}>
        {left.text}
      </div>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: rows of one diff never reorder
      <div key={i} className="col-span-2 grid grid-cols-subgrid">
        <SplitSide row={left} side="old" language={language} />
        <SplitSide row={right} side="new" language={language} />
      </div>
    ),
  )
}

function ModeButton(props: { on: boolean; icon: IconName; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.on}
      className={cn(iconButton({ small: true, on: props.on }), AI_FOCUS)}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  )
}

export function DiffView({
  before,
  after,
  patch,
  filename,
  language,
  mode: held,
  defaultMode = "unified",
  onModeChange,
  context = 3,
  header = true,
  actions,
  unifiedLabel = "Show one column",
  splitLabel = "Show old and new side by side",
  unchangedLabel = (lines) => `Show ${lines} unchanged ${lines === 1 ? "line" : "lines"}`,
  emptyLabel = "No changes",
  copyLabel = "Copy the new version",
  copiedLabel,
  statLabel,
  review,
  onReview,
  changeLabel = (at, of) => `Change ${at} of ${of}`,
  keepLabel = "Keep",
  undoLabel = "Undo",
  className,
}: {
  before?: string
  after?: string
  patch?: string
  filename?: string
  language?: string
  mode?: DiffMode
  defaultMode?: DiffMode
  onModeChange?: (mode: DiffMode) => void
  context?: number
  header?: boolean
  actions?: ReactNode
  unifiedLabel?: string
  splitLabel?: string
  unchangedLabel?: (lines: number) => string
  emptyLabel?: string
  copyLabel?: string
  copiedLabel?: string
  statLabel?: (added: number, removed: number) => string
  review?: Readonly<Record<number, DiffVerdict | undefined>>
  onReview?: (change: number, verdict: DiffVerdict | undefined) => void
  changeLabel?: (at: number, of: number) => string
  keepLabel?: string
  undoLabel?: string
  className?: string
}) {
  const root = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const tight = useUnder(root, SPLIT_FROM)
  const [more, onScroll] = useMoreRight(body)
  const [own, setOwn] = useState(defaultMode)
  const [opened, setOpened] = useState<readonly number[]>([])
  const parsed = useMemo(
    () =>
      patch !== undefined ? parsePatch(patch) : { rows: diffLines(before ?? "", after ?? ""), filename: undefined },
    [patch, before, after],
  )
  const chunks = useMemo(() => foldSame(parsed.rows, Math.max(0, context)), [parsed, context])
  const stat = diffStat(parsed.rows)
  const changes = chunks.filter(isChange).length
  const changeOf = (i: number) => chunks.slice(0, i).filter(isChange).length
  const name = filename ?? parsed.filename
  const lang = language ?? (name?.includes(".") ? (name.split(".").pop() ?? "") : "")
  const mode = held ?? own
  const split = mode === "split" && !tight
  const pick = (next: DiffMode) => {
    setOwn(next)
    onModeChange?.(next)
  }
  const widest = parsed.rows.reduce(
    (most, row) => Math.max(most, "new" in row ? row.new : 0, "old" in row ? row.old : 0),
    1,
  )
  const empty = stat.added + stat.removed === 0
  const lines = parsed.rows.filter((row) => row.kind !== "hunk")
  const one = lines.every((row) => row.kind === "add") || lines.every((row) => row.kind === "del")
  return (
    <figure
      ref={root}
      className={cn(AI_BLOCK, "m-0 flex min-w-0 flex-col", className)}
      data-diff-mode={split ? "split" : "unified"}
    >
      {header && (
        <figcaption className={CODE_HEAD}>
          <Icon name="file-diff" className="text-subtle-foreground" />
          {name && (
            <span className={CODE_LABEL} title={name}>
              {name}
            </span>
          )}
          <DiffStat added={stat.added} removed={stat.removed} label={statLabel} />
          <span className="ml-auto flex flex-none items-center gap-0.5">
            {actions}
            {!tight && !empty && (held === undefined || onModeChange) && (
              <>
                <ModeButton
                  on={mode === "unified"}
                  icon="layout-rows"
                  label={unifiedLabel}
                  onClick={() => pick("unified")}
                />
                <ModeButton
                  on={mode === "split"}
                  icon="layout-columns"
                  label={splitLabel}
                  onClick={() => pick("split")}
                />
              </>
            )}
            {(after !== undefined || patch !== undefined) && (
              <CopyButton text={after ?? patch ?? ""} label={copyLabel} copiedLabel={copiedLabel} />
            )}
          </span>
        </figcaption>
      )}
      {empty ? (
        <p className={cn("m-0 px-4 font-sans text-meta text-subtle-foreground", header ? "pb-3" : "py-3")}>
          {emptyLabel}
        </p>
      ) : (
        <div
          ref={body}
          onScroll={onScroll}
          tabIndex={split ? undefined : 0}
          className={cn(
            CODE_TEXT,
            "min-w-0 overflow-hidden rounded-b-[inherit] pb-2 focus-visible:outline-none",
            !split && "overflow-x-auto scrollbar-quiet",
            !header && "rounded-t-[inherit]",
            more && FADE_RIGHT,
          )}
          style={{ ["--gutter" as string]: `calc(${String(widest).length}ch + 14px)` }}
        >
          <div
            key={split ? "split" : "unified"}
            className={cn("motion-safe:animate-fade-in", split ? "grid grid-cols-2" : "w-max min-w-full")}
          >
            {chunks.map((chunk, i) =>
              chunk.gap && !opened.includes(i) ? (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: chunks of one diff never reorder
                  key={i}
                  type="button"
                  className={cn(GAP_ROW, split && "col-span-2")}
                  onClick={() => setOpened([...opened, i])}
                >
                  <Icon name="expand" />
                  {unchangedLabel(chunk.rows.length)}
                </button>
              ) : (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: chunks of one diff never reorder
                  key={i}
                  data-verdict={isChange(chunk) ? review?.[changeOf(i)] : undefined}
                  className={cn(
                    "group/change",
                    split && "col-span-2 grid grid-cols-subgrid",
                    chunk.gap && "motion-safe:animate-fade-in",
                  )}
                >
                  {onReview && isChange(chunk) && (
                    <div
                      className={cn(
                        "flex min-h-8 items-center gap-1 px-4 font-sans text-meta text-subtle-foreground touch:min-h-11",
                        split && "col-span-2",
                      )}
                    >
                      <span className="mr-1 tabular-nums">{changeLabel(changeOf(i) + 1, changes)}</span>
                      {(["kept", "undone"] as const).map((verdict) => {
                        const on = review?.[changeOf(i)] === verdict
                        return (
                          <button
                            key={verdict}
                            type="button"
                            aria-pressed={on}
                            className={cn(VERDICT, on ? VERDICT_ON[verdict] : VERDICT_OFF)}
                            onClick={() => onReview(changeOf(i), on ? undefined : verdict)}
                          >
                            <Icon name={verdict === "kept" ? "check" : "undo"} />
                            {verdict === "kept" ? keepLabel : undoLabel}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <div
                    className={cn(
                      "transition-opacity duration-180 ease-out motion-reduce:transition-none",
                      split && "col-span-2 grid grid-cols-subgrid",
                      "group-data-[verdict=undone]/change:opacity-40",
                    )}
                  >
                    <Rows rows={chunk.rows} split={split} language={lang} one={one} />
                  </div>
                </div>
              ),
            )}
          </div>
        </div>
      )}
    </figure>
  )
}
