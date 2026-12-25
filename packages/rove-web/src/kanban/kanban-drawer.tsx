import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { readForm } from "@sma1lboy/rove-core/lib/pure/form-draft.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { type ClipboardEvent, type DragEvent, useEffect, useRef, useState } from "react"
import { primaryModifier } from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { deviceHint, isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { capital, fill, useCopy } from "../mods/pages-kit.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { composing } from "../terminal/composer/ime.ts"
import { getDraft } from "../terminal/composer/term-drafts.ts"
import { closeDialog, toast } from "../ui.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { CHIPS_ROW, FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { KICKER } from "../ui/controls/text.ts"
import {
  KB_AGE,
  KB_BODY,
  KB_DRAWER_HEAD,
  KB_EVENT,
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
  repo: string
  issue: Issue
  mode: "detail" | "create"
  engines: readonly EngineOption[]
  defaultEngine: string
  onOutcome: (outcome: Outcome) => Promise<void>
}) {
  const { kanban } = useCopy()
  const { issue, mode } = props
  const create = mode === "create"
  const linkedTaskId = !create && issue.taskId ? issue.taskId : null
  const startable = create || (!linkedTaskId && issue.status !== "done")
  const key = `form/story/${props.repo}#${create ? "new" : issue.id}`
  const from = { title: issue.title, body: issue.body }
  const form = useFormDraft(key, from)
  const { title, body } = form.now
  const [status, setStatus] = useState<IssueStatus>(issue.status)
  const [engine, setEngine] = useState(props.defaultEngine)
  const [placement, setPlacement] = useState<Placement>(PLACEMENTS[0] as Placement)
  const [jump, setJump] = useState(false)
  const [uploading, setUploading] = useState(false)
  const { busy, error, submit } = useSubmit()
  const refs = useRef<Partial<Record<Field, HTMLElement | null>>>({})
  const at = (field: Field) => (el: HTMLElement | null) => {
    refs.current[field] = el
  }
  const grow = useGrow(body, at("description"))
  const first: Field = create ? "title" : startable ? "workspace" : linkedTaskId ? "open" : "title"
  useEffect(() => refs.current[first]?.focus({ preventScroll: isTouch() }), [first])

  const draft = (): Draft => ({ title: title.trim() || issue.title, body, status })
  const choice = (): StartChoice => ({ engine, placement, jump })
  const leave = (outcome: Outcome | null) => {
    if (busy) return
    if (outcome)
      void submit(async () => {
        await props.onOutcome(outcome)
        form.clear()
      })
    else closeDialog()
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
  const close = () => leave(create || error ? null : { kind: "close", ...draft() })

  const latest = useRef({ commit, saveOnly })
  latest.current = { commit, saveOnly }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const act =
        e.key === "Enter" && (e.ctrlKey || e.metaKey)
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
      form.patch({ body: withImagePlaceholders(readForm(getDraft(key), from).body, paths) })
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

  const failed = error && (
    <>
      <ErrorLine>{error}</ErrorLine>
      {!create && (
        <Button className="self-start" disabled={busy} onClick={() => leave({ kind: "close", ...draft() })}>
          {t("dialog.save")}
        </Button>
      )}
    </>
  )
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
    <div className="contents" onPaste={onPaste} onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <DialogShell title={create ? t("pages.newCard") : `#${issue.id}`} wide keeps onClose={close}>
        <div className={DIALOG_BODY}>
          {!create && (
            <p className={KB_DRAWER_HEAD}>
              <span className={`${KICKER} ${statusTone}`}>{statusLabel(status)}</span>
              <span className={`${KICKER} text-muted-foreground`}>
                {fill(kanban.detail.created, { date: issue.created })}
              </span>
              {linkedTaskId && <span className={`${KICKER} text-primary`}>{kanban.detail.linked}</span>}
            </p>
          )}
          <label className={FIELD}>
            <span className={`${FIELD_LABEL}`}>{kanban.detail.titleLabel}</span>
            <input
              ref={at("title")}
              className={INPUT}
              spellCheck={false}
              value={title}
              onChange={(e) => form.patch({ title: e.target.value.replace(/[\r\n]+/g, " ") })}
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
              onChange={(e) => form.patch({ body: e.target.value })}
            />
          </label>

          {!create && (
            <div className={FIELD}>
              <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                {kanban.detail.statusLabel}
                <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→</span>
              </span>
              <ChipRow
                chosenRef={at("status")}
                label={kanban.detail.statusLabel}
                value={status}
                onChange={setStatus}
                choices={ISSUE_STATUSES.map((id) => ({ id, label: statusLabel(id) }))}
              />
            </div>
          )}

          {startable ? (
            <>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {kanban.detail.engine}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→</span>
                </span>
                <ChipRow
                  chosenRef={at("engine")}
                  label={kanban.detail.engine}
                  value={engine}
                  onChange={setEngine}
                  onEnter={commit}
                  choices={props.engines.map((option) => ({ id: option.id, label: option.name }))}
                />
              </div>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {kanban.detail.workspace}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>↑/↓</span>
                </span>
                <ChipRow
                  chosenRef={at("workspace")}
                  label={kanban.detail.workspace}
                  flow="column"
                  stacked
                  value={placement}
                  onChange={setPlacement}
                  onEnter={commit}
                  choices={PLACEMENTS.map((id) => ({ id, label: kanban.detail.placement[id] }))}
                />
              </div>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {kanban.detail.jumpLabel}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→</span>
                </span>
                <ChipRow
                  chosenRef={at("jump")}
                  label={kanban.detail.jumpLabel}
                  value={jump ? "follow" : "stay"}
                  onChange={(id) => setJump(id === "follow")}
                  onEnter={commit}
                  choices={(["stay", "follow"] as const).map((id) => ({ id, label: kanban.detail.jump[id] }))}
                />
              </div>
              <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
                <Legend text={deviceHint(create ? kanban.detail.createLegend : kanban.detail.startLegend)} />
              </p>
              {failed}
              <div className={ACTIONS}>
                {create && (
                  <Button variant="link" disabled={busy} onClick={saveOnly}>
                    {t("pages.storySave")}
                  </Button>
                )}
                <Button tone="primary" disabled={busy} onClick={commit}>
                  {t(create ? "pages.storySaveStart" : "pages.storyStart")}
                </Button>
              </div>
            </>
          ) : linkedTaskId ? (
            <>
              {failed}
              <div className={FIELD}>
                <span className={`${FIELD_LABEL}`}>{kanban.detail.sessionLabel}</span>
                <div className={CHIPS_ROW}>
                  <Button
                    ref={at("open")}
                    tone="primary"
                    onClick={() => leave({ kind: "open", taskId: linkedTaskId, ...draft() })}
                  >
                    {kanban.detail.openAction}
                  </Button>
                  <Button variant="link" ref={at("unlink")} onClick={() => leave({ kind: "unlink", ...draft() })}>
                    {kanban.detail.unlinkAction}
                  </Button>
                </div>
              </div>
              <EventsFeed model={props.model} taskId={linkedTaskId} />
              <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
                <Legend text={deviceHint(kanban.detail.openLegend)} />
              </p>
            </>
          ) : (
            <>
              {failed}
              <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
                <Legend text={deviceHint(kanban.detail.doneNote)} />
              </p>
            </>
          )}
        </div>
      </DialogShell>
    </div>
  )
}
