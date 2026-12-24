import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { haptic } from "@sma1lboy/rove-ui/haptic.ts"
import { SHEET_LIST, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { TaskRow, TaskRowPr } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { type PrMark, leadPrMark, prMark, sessionPrMark } from "../rail/rail-glyphs.ts"
import {
  PR_CHIP,
  PR_CHIP_COUNT,
  PR_CHIP_FACE,
  PR_CHIP_GLYPH,
  PR_CHIP_HIT,
  PR_LIST_GLYPH,
  PR_LIST_ITEM,
  PR_LIST_LINE,
  PR_LIST_META,
  PR_LIST_STATE,
  PR_LIST_STATS,
  PR_LIST_TITLE,
  PR_SHEET_LIST,
  prListClass,
} from "../ui/rail/rail.ts"

interface Entry {
  readonly task: TaskRow
  readonly pr: TaskRowPr
  readonly mark: PrMark
}

export function prRepo(url: string | undefined): string | undefined {
  const match = url?.match(/^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/(?:pull|merge_requests|-\/merge_requests)\//)
  return match?.[1]
}

const capitalize = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

function stateText(mark: PrMark): string {
  return [t(`rail.pr.state.${mark.state}`), ...(mark.checks ? [t(`rail.pr.checks.${mark.checks}`)] : [])].join(", ")
}

export function prEntries(tasks: readonly TaskRow[]): Entry[] {
  const byPr = new Map<string, Entry>()
  for (const task of tasks) {
    const own = prMark(task)
    const found = [
      ...(own && task.pr ? [{ pr: task.pr, mark: own }] : []),
      ...(task.sessionPrs ?? []).flatMap((pr) => {
        const mark = sessionPrMark(pr)
        return mark ? [{ pr, mark }] : []
      }),
    ]
    for (const { pr, mark } of found) {
      const key = pr.url ?? (pr.number !== undefined ? `${task.repo}#${pr.number}` : task.id)
      const kept = byPr.get(key)
      const unpolled = pr.lifecycle === "unknown"
      const keptUnpolled = kept?.pr.lifecycle === "unknown"
      if (
        !kept ||
        (keptUnpolled && !unpolled) ||
        (unpolled === keptUnpolled && leadPrMark([kept.mark, mark]) !== kept.mark)
      )
        byPr.set(key, { task, pr, mark })
    }
  }
  return [...byPr.values()]
}

const STATE_ORDER = { open: 0, merged: 1, closed: 2 } as const
const byState = (entries: readonly Entry[]): Entry[] =>
  [...entries].sort((a, b) => STATE_ORDER[a.mark.state] - STATE_ORDER[b.mark.state])

const entryKey = (task: TaskRow, pr: TaskRowPr): string => pr.url ?? `${task.id}#${pr.number ?? ""}`

function PrSummary({ task, pr, mark }: Entry) {
  const repo = prRepo(pr.url)
  const stats = pr.additions !== undefined && pr.deletions !== undefined
  return (
    <>
      <span className={PR_LIST_TITLE}>{pr.title || task.label}</span>
      <span className={PR_LIST_LINE}>
        <span className={`${PR_LIST_STATE} ${mark.tone}`}>
          <span className={PR_LIST_GLYPH}>
            <Mark is={mark.glyph} />
          </span>
          {capitalize(t(`rail.pr.state.${mark.state}`))}
        </span>
        <span className={PR_LIST_META}>
          {[
            ...(mark.checks ? [t(`rail.pr.checks.${mark.checks}`)] : []),
            [repo, pr.number !== undefined ? `#${pr.number}` : ""].filter(Boolean).join(" "),
          ]
            .filter(Boolean)
            .map((part) => `, ${part}`)
            .join("")}
        </span>
        {stats && (
          <span className={PR_LIST_STATS}>
            <span className="text-success">+{pr.additions}</span>
            <span className="text-error">−{pr.deletions}</span>
          </span>
        )}
      </span>
    </>
  )
}

const chipLabel = (entries: readonly Entry[], lead: PrMark): string =>
  entries.length === 1
    ? `PR #${entries[0]?.pr.number ?? ""}, ${stateText(lead)}`
    : t("rail.pr.many", { count: entries.length })

function PrChipSheet({ entries, lead }: { entries: readonly Entry[]; lead: PrMark }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: inside the row's button; keys go to the row */}
      <span
        className={PR_CHIP_HIT}
        data-pr-chip
        aria-label={chipLabel(entries, lead)}
        onClick={(e) => {
          e.stopPropagation()
          haptic()
          setOpen(true)
        }}
      >
        <span className={`${PR_CHIP_FACE} ${lead.tone}`}>
          <span className={PR_CHIP_GLYPH}>
            <Mark is={lead.glyph} />
          </span>
          {entries.length > 1 && <span className={PR_CHIP_COUNT}>{entries.length}</span>}
        </span>
      </span>
      {open && (
        <span
          className="contents"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
        >
          <Sheet
            label={chipLabel(entries, lead)}
            title={entries.length > 1 ? chipLabel(entries, lead) : undefined}
            onClose={() => setOpen(false)}
          >
            {(close) => (
              <div className={`${SHEET_LIST} ${PR_SHEET_LIST}`} data-pr-sheet>
                {byState(entries).map((entry) => (
                  <SheetRow
                    key={entryKey(entry.task, entry.pr)}
                    stacked
                    disabled={!entry.pr.url}
                    onClick={() => {
                      close()
                      window.open(entry.pr.url, "_blank", "noopener")
                    }}
                  >
                    <PrSummary {...entry} />
                  </SheetRow>
                ))}
              </div>
            )}
          </Sheet>
        </span>
      )}
    </>
  )
}

export function PrChip({ tasks, onOpen, sheet }: { tasks: readonly TaskRow[]; onOpen?: () => void; sheet?: boolean }) {
  const entries = prEntries(tasks)
  const lead = leadPrMark(entries.map((entry) => entry.mark))
  if (!lead) return null
  return sheet ? (
    <PrChipSheet entries={entries} lead={lead} />
  ) : (
    <PrChipCard entries={entries} lead={lead} onOpen={onOpen} />
  )
}

function PrChipCard({ entries, lead, onOpen }: { entries: readonly Entry[]; lead: PrMark; onOpen?: () => void }) {
  const [at, setAt] = useState<DOMRect | null>(null)
  const [closing, setClosing] = useState(false)
  const chip = useRef<HTMLSpanElement>(null)
  const leave = useRef<number | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const coarse = isTouch()
  useLayoutEffect(() => {
    const el = list.current
    if (!el || !at) return
    const box = el.getBoundingClientRect()
    if (box.right > window.innerWidth - 8) {
      el.style.left = `${Math.max(8, window.innerWidth - box.width - 8)}px`
      el.style.top = `${at.bottom + 6}px`
    }
    const overflow = el.getBoundingClientRect().bottom - (window.innerHeight - 8)
    if (overflow > 0) el.style.top = `${Math.max(8, el.getBoundingClientRect().top - overflow)}px`
  }, [at])
  const show = () => {
    onOpen?.()
    if (leave.current !== null) window.clearTimeout(leave.current)
    leave.current = null
    setClosing(false)
    if (chip.current && !at) setAt(chip.current.getBoundingClientRect())
  }
  const hide = () => {
    setClosing(true)
    leave.current = window.setTimeout(() => setAt(null), 140)
  }
  useEffect(() => {
    if (!coarse || !at) return
    const away = (e: PointerEvent) => {
      const target = e.target as Node
      if (chip.current?.contains(target) || list.current?.contains(target)) return
      setClosing(true)
      leave.current = window.setTimeout(() => setAt(null), 140)
    }
    document.addEventListener("pointerdown", away, true)
    return () => document.removeEventListener("pointerdown", away, true)
  }, [coarse, at])
  useEffect(
    () => () => {
      if (leave.current !== null) window.clearTimeout(leave.current)
    },
    [],
  )
  const label = chipLabel(entries, lead)
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the tap is touch-only; keys go to the row's button
    <span
      ref={chip}
      className={`chip ${PR_CHIP} ${lead.tone}`}
      aria-label={label}
      onMouseEnter={coarse ? undefined : show}
      onMouseLeave={coarse ? undefined : hide}
      onClick={(e) => {
        if (!coarse) return
        e.stopPropagation()
        if (at && !closing) hide()
        else show()
      }}
    >
      <span className={PR_CHIP_GLYPH}>
        <Mark is={lead.glyph} />
      </span>
      <span className={PR_CHIP_COUNT}>{entries.length > 1 && entries.length}</span>
      {at &&
        createPortal(
          <div
            ref={list}
            className={prListClass(closing)}
            style={{ top: at.top - 6, left: at.right + 8 }}
            onMouseEnter={coarse ? undefined : show}
            onMouseLeave={coarse ? undefined : hide}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
          >
            {entries.map(({ task, pr, mark }) => (
              <button
                key={entryKey(task, pr)}
                type="button"
                className={PR_LIST_ITEM}
                disabled={!pr?.url}
                onClick={() => pr?.url && window.open(pr.url, "_blank", "noopener")}
              >
                <PrSummary task={task} pr={pr} mark={mark} />
              </button>
            ))}
          </div>,
          document.body,
        )}
    </span>
  )
}
