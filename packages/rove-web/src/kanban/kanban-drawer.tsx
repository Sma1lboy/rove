import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import {
  ACTIONS,
  DIALOG_BODY,
  DIALOG_HEAD,
  DIALOG_TITLE,
  INPUT,
  LINK,
  OVERLAY,
  TEXTAREA,
  dialogClass,
} from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { type ClipboardEvent, type DragEvent, type KeyboardEvent, useEffect, useRef, useState } from "react"
import { primaryModifier } from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { deviceHint, isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { capital, fill, useCopy } from "../mods/pages-kit.ts"
import { composing } from "../terminal/composer/ime.ts"
import { SelectorField } from "../transcript/selector-field.tsx"
import { closeDialog, toast } from "../ui.ts"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { DialogClose } from "../ui/controls/nav-button.tsx"
import { KICKER } from "../ui/controls/text.ts"
import {
  KB_AGE,
  KB_BODY,
  KB_DRAWER,
  KB_DRAWER_HEAD,
  KB_EVENT,
  KB_GROUP,
  KB_HINT,
  KB_LABEL,
  KB_LEGEND,
  KB_SECTION,
} from "../ui/pages/kanban.ts"
import { MAX_ATTACHMENT_BYTES, putAttachment, withImagePlaceholders } from "./kanban-attach.ts"
import { PLACEMENTS, type Placement } from "./kanban-start.ts"

export const ISSUE_STATUSES = ["open", "doing", "hold", "done"] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

export interface Issue {
  readonly id: number
  readonly title: string
  readonly status: IssueStatus
  readonly created: string
  readonly body: string
  readonly taskId?: string
}

export interface EngineOption {
  readonly id: string
  readonly name: string
}

export interface Draft {
  readonly title: string
  readonly body: string
  readonly status: IssueStatus
}

export interface StartChoice {
  readonly engine: string
  readonly placement: Placement
  readonly jump: boolean
}

export type Outcome =
  | ({ kind: "start" } & StartChoice & Draft)
  | ({ kind: "open"; taskId: string } & Draft)
  | ({ kind: "unlink" } & Draft)
  | ({ kind: "close" } & Draft)
  | { kind: "create"; title: string; body: string; start: StartChoice | null }

type Field = "title" | "description" | "status" | "engine" | "workspace" | "jump" | "open" | "unlink"

interface EventRow {
  readonly kind: string
  readonly at: number
  readonly tail: string
}

function EventsFeed({ model, taskId }: { model: AppModel; taskId: string }) {
  const { kanban } = useCopy()
  const [rows, setRows] = useState<readonly EventRow[] | null>(null)
  useEffect(() => {
    let live = true
    model.client
      .request<{ events: EventRow[] }>("task.events", { taskId })
      .then((res) => live && setRows(res.events))
      .catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [model, taskId])
  return (
    <div className={KB_SECTION}>
      <h2 className={`${KICKER} text-muted-foreground`}>{kanban.detail.eventsLabel}</h2>
      {rows === null ? (
        <p className="text-muted-foreground">{kanban.detail.eventsLoading}</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">{kanban.detail.eventsNone}</p>
      ) : (
        rows.map((row) => (
          <div key={`${row.at}:${row.kind}:${row.tail}`} className={`mono ${KB_EVENT}`}>
            <span className={`text-muted-foreground ${KB_AGE}`}>{relativeAge(row.at)}</span>
            <span>{row.kind}</span>
            {row.tail && <span className="text-muted-foreground">{row.tail}</span>}
          </div>
        ))
      )}
    </div>
  )
}

export function IssueDrawer(props: {
  model: AppModel
  issue: Issue
  mode: "detail" | "create"
  engines: readonly EngineOption[]
  defaultEngine: string
  onOutcome: (outcome: Outcome) => void
}) {
  const { kanban } = useCopy()
  const { issue, mode } = props
  const create = mode === "create"
  const linkedTaskId = !create && issue.taskId ? issue.taskId : null
  const startable = create || (!linkedTaskId && issue.status !== "done")
  const [title, setTitle] = useState(issue.title)
  const [body, setBody] = useState(issue.body)
  const [status, setStatus] = useState<IssueStatus>(issue.status)
  const [engine, setEngine] = useState(props.defaultEngine)
  const [placement, setPlacement] = useState<Placement>(PLACEMENTS[0] as Placement)
  const [jump, setJump] = useState(false)
  const [uploading, setUploading] = useState(false)
  const refs = useRef<Partial<Record<Field, HTMLElement | null>>>({})
  const at = (field: Field) => (el: HTMLElement | null) => {
    refs.current[field] = el
  }
  const grow = useGrow(body, at("description"))
  const first: Field = create ? "title" : startable ? "workspace" : linkedTaskId ? "open" : "title"
  useEffect(() => refs.current[first]?.focus(), [first])

  const draft = (): Draft => ({ title: title.trim() || issue.title, body, status })
  const choice = (): StartChoice => ({ engine, placement, jump })
  const leave = (outcome: Outcome | null) => {
    closeDialog()
    if (outcome) props.onOutcome(outcome)
  }
  const needTitle = () => {
    if (title.trim()) return true
    refs.current.title?.focus()
    return false
  }
  const commit = () => {
    if (create) {
      if (needTitle()) leave({ kind: "create", title: title.trim(), body, start: choice() })
    } else if (startable) leave({ kind: "start", ...choice(), ...draft() })
    else if (linkedTaskId) leave({ kind: "open", taskId: linkedTaskId, ...draft() })
  }
  const saveOnly = () => {
    if (create && needTitle()) leave({ kind: "create", title: title.trim(), body, start: null })
  }
  const close = () => leave(create ? null : { kind: "close", ...draft() })

  const latest = useRef({ commit, saveOnly, close })
  latest.current = { commit, saveOnly, close }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const act =
        e.key === "Escape"
          ? latest.current.close
          : e.key === "Enter" && (e.ctrlKey || e.metaKey)
            ? latest.current.commit
            : e.key.toLowerCase() === "s" && primaryModifier(e)
              ? latest.current.saveOnly
              : null
      if (!act) return
      e.preventDefault()
      e.stopImmediatePropagation()
      act()
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [])

  const attach = async (files: File[]) => {
    const big = files.find((file) => file.size > MAX_ATTACHMENT_BYTES)
    if (big) {
      toast(t("pages.attachTooLarge", { name: big.name || big.type }), "error")
      return
    }
    setUploading(true)
    try {
      const paths = await Promise.all(files.map((file) => putAttachment(props.model.client, file)))
      setBody((current) => withImagePlaceholders(current, paths))
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      setUploading(false)
    }
  }
  const onPaste = (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files)
    if (files.length === 0) return
    e.preventDefault()
    void attach(files)
  }
  const onDrop = (e: DragEvent) => {
    const files = Array.from(e.dataTransfer.files)
    e.preventDefault()
    if (files.length > 0) void attach(files)
  }

  const cycle = <T,>(list: readonly T[], current: T, dir: 1 | -1): T =>
    list[(Math.max(0, list.indexOf(current)) + dir + list.length) % list.length] as T
  const selector = (axis: "x" | "y", step: (dir: 1 | -1) => void, enter?: () => void) => (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const dirs: Record<string, 1 | -1> =
      axis === "x" ? { ArrowRight: 1, l: 1, ArrowLeft: -1, h: -1 } : { ArrowDown: 1, ArrowUp: -1 }
    const dir = dirs[e.key]
    if (dir) step(dir)
    else if (e.key === "Enter" && enter) enter()
    else return
    e.preventDefault()
  }
  const statusTone =
    status === "done"
      ? "text-success"
      : status === "hold"
        ? "text-warning"
        : status === "doing"
          ? "text-primary"
          : "text-muted-foreground"
  const statusLabel = (value: IssueStatus) => capital(kanban.detail.status[value])

  return (
    <div className={OVERLAY} onMouseDown={(e) => e.target === e.currentTarget && latest.current.close()}>
      <dialog
        open
        className={`${dialogClass(true)} ${KB_DRAWER}`}
        aria-label={create ? t("pages.newCard") : `#${issue.id}`}
        onPaste={onPaste}
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
      >
        <div className={DIALOG_HEAD}>
          {create ? (
            <h1 className={DIALOG_TITLE}>{t("pages.newCard")}</h1>
          ) : (
            <h1 className={`${DIALOG_TITLE} ${KB_DRAWER_HEAD}`}>
              <span>#{issue.id}</span>
              <span className={`${KICKER} ${statusTone}`}>{statusLabel(status)}</span>
              <span className={`${KICKER} text-muted-foreground`}>
                {fill(kanban.detail.created, { date: issue.created })}
              </span>
              {linkedTaskId && <span className={`${KICKER} text-primary`}>{kanban.detail.linked}</span>}
            </h1>
          )}
          <DialogClose onClick={() => latest.current.close()} />
        </div>
        <div className={DIALOG_BODY}>
          <label className={FIELD}>
            <span className={`${FIELD_LABEL}`}>{kanban.detail.titleLabel}</span>
            <input
              ref={at("title")}
              className={INPUT}
              spellCheck={false}
              value={title}
              onChange={(e) => setTitle(e.target.value.replace(/[\r\n]+/g, " "))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !composing(e)) {
                  e.preventDefault()
                  refs.current.description?.focus()
                }
              }}
            />
          </label>
          <label className={FIELD}>
            <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
              {kanban.detail.description}
              <span className={`text-muted-foreground ${KB_HINT}`}>
                {isTouch() ? t("pages.attachHintTouch") : capital(kanban.detail.attachHint)}
              </span>
              {uploading && <span className="text-primary">…</span>}
            </span>
            <textarea
              ref={grow}
              className={`${INPUT} ${TEXTAREA} ${KB_BODY}`}
              rows={8}
              spellCheck={false}
              placeholder={kanban.detail.noDescription}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>

          {!create && (
            <div className={FIELD}>
              <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                {kanban.detail.statusLabel}
                <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→</span>
              </span>
              <SelectorField
                fieldRef={at("status")}
                label={kanban.detail.statusLabel}
                className={CHIPS_ROW}
                onKeyDown={selector("x", (dir) => setStatus(cycle(ISSUE_STATUSES, status, dir)))}
              >
                {ISSUE_STATUSES.map((value) => (
                  <button
                    type="button"
                    key={value}
                    tabIndex={-1}
                    aria-pressed={value === status}
                    className={chipClass(value === status)}
                    onClick={() => {
                      setStatus(value)
                      refs.current.status?.focus()
                    }}
                  >
                    {statusLabel(value)}
                  </button>
                ))}
              </SelectorField>
            </div>
          )}

          {startable ? (
            <>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {kanban.detail.engine}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→</span>
                </span>
                <SelectorField
                  fieldRef={at("engine")}
                  label={kanban.detail.engine}
                  className={CHIPS_ROW}
                  onKeyDown={selector(
                    "x",
                    (dir) =>
                      setEngine(
                        cycle(
                          props.engines.map((option) => option.id),
                          engine,
                          dir,
                        ),
                      ),
                    commit,
                  )}
                >
                  {props.engines.map((option) => (
                    <button
                      type="button"
                      key={option.id}
                      tabIndex={-1}
                      aria-pressed={option.id === engine}
                      className={chipClass(option.id === engine)}
                      onClick={() => {
                        setEngine(option.id)
                        refs.current.engine?.focus()
                      }}
                    >
                      {option.name}
                    </button>
                  ))}
                </SelectorField>
              </div>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {kanban.detail.workspace}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>↑/↓</span>
                </span>
                <SelectorField
                  fieldRef={at("workspace")}
                  label={kanban.detail.workspace}
                  className={`${CHIPS_ROW} flex-col items-start`}
                  onKeyDown={selector("y", (dir) => setPlacement(cycle(PLACEMENTS, placement, dir)), commit)}
                >
                  {PLACEMENTS.map((option) => (
                    <button
                      type="button"
                      key={option}
                      tabIndex={-1}
                      aria-pressed={option === placement}
                      className={chipClass(option === placement)}
                      onClick={() => {
                        setPlacement(option)
                        refs.current.workspace?.focus()
                      }}
                    >
                      {kanban.detail.placement[option]}
                    </button>
                  ))}
                </SelectorField>
              </div>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {kanban.detail.jumpLabel}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→</span>
                </span>
                <SelectorField
                  fieldRef={at("jump")}
                  label={kanban.detail.jumpLabel}
                  className={CHIPS_ROW}
                  onKeyDown={selector("x", () => setJump(!jump), commit)}
                >
                  {([false, true] as const).map((follow) => (
                    <button
                      type="button"
                      key={String(follow)}
                      tabIndex={-1}
                      aria-pressed={follow === jump}
                      className={chipClass(follow === jump)}
                      onClick={() => {
                        setJump(follow)
                        refs.current.jump?.focus()
                      }}
                    >
                      {follow ? kanban.detail.jump.follow : kanban.detail.jump.stay}
                    </button>
                  ))}
                </SelectorField>
              </div>
              <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
                <Legend text={deviceHint(create ? kanban.detail.createLegend : kanban.detail.startLegend)} />
              </p>
              <div className={ACTIONS}>
                {create && (
                  <button type="button" className={LINK} onClick={saveOnly}>
                    {t("pages.storySave")}
                  </button>
                )}
                <Button tone="primary" onClick={commit}>
                  {t(create ? "pages.storySaveStart" : "pages.storyStart")}
                </Button>
              </div>
            </>
          ) : linkedTaskId ? (
            <>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL}`}>{kanban.detail.sessionLabel}</span>
                <div className={`${CHIPS_ROW} ${KB_GROUP}`}>
                  <button
                    ref={at("open")}
                    type="button"
                    className={chipClass(true)}
                    onClick={() => leave({ kind: "open", taskId: linkedTaskId, ...draft() })}
                  >
                    {kanban.detail.openAction}
                  </button>
                  <button
                    ref={at("unlink")}
                    type="button"
                    className={chipClass()}
                    onClick={() => leave({ kind: "unlink", ...draft() })}
                  >
                    {kanban.detail.unlinkAction}
                  </button>
                </div>
              </div>
              <EventsFeed model={props.model} taskId={linkedTaskId} />
              <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
                <Legend text={deviceHint(kanban.detail.openLegend)} />
              </p>
            </>
          ) : (
            <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
              <Legend text={deviceHint(kanban.detail.doneNote)} />
            </p>
          )}
        </div>
      </dialog>
    </div>
  )
}
