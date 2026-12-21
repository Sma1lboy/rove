import {
  AUTOMATION_EVENT_KINDS,
  type AutomationEventKind,
  type ComposerDraft,
  EMPTY_DRAFT,
  buildEventTriggerFromDraft,
  canSubmitDraft,
  draftTriggerMode,
  firstIncompleteField,
} from "@sma1lboy/rove-core/automations/automation-composer-core.ts"
import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import {
  CRON_SEGMENTS,
  describeCronWith,
  moveSegmentCursor,
  previewScheduleWith,
  setSegment,
  splitCron,
  stepSegment,
} from "@sma1lboy/rove-core/automations/cron-core.ts"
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
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { deviceHint } from "../keys/key-hints.ts"
import { capital, capitalOr, projectLabel, repoKey, useCopy, useCronTranslate } from "../mods/pages-kit.ts"
import { composing } from "../terminal/composer/ime.ts"
import { SelectorField } from "../transcript/selector-field.tsx"
import { closeDialog } from "../ui.ts"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { DialogClose } from "../ui/controls/nav-button.tsx"
import { KB_DRAWER, KB_HINT, KB_LABEL, KB_LEGEND } from "../ui/pages/kanban.ts"
import { RT_CRON, RT_CRON_STEP, RT_CRON_STEP_BUTTON, rtCronCellClass } from "../ui/pages/routines.ts"

export interface TargetTask {
  readonly id: string
  readonly title: string
  readonly repo: string
}

export function routineCreateArgs(draft: ComposerDraft) {
  const trigger =
    draftTriggerMode(draft) === "event"
      ? buildEventTriggerFromDraft(draft.eventKind ?? "ci_failed", draft.eventFilter)
      : null
  return {
    ...(draft.repo === null ? {} : { repo: draft.repo }),
    name: draft.name,
    prompt: draft.prompt,
    ...(trigger
      ? {
          event: trigger.kind,
          ...(trigger.filter?.branch ? { eventBranch: trigger.filter.branch } : {}),
          ...(trigger.filter?.event ? { eventName: trigger.filter.event } : {}),
          ...(trigger.filter?.action ? { eventAction: trigger.filter.action } : {}),
        }
      : { schedule: draft.schedule }),
    ...(draft.target ? { targetTask: draft.target.taskId, targetTab: draft.target.tabId } : {}),
  }
}

export function RoutineComposer(props: {
  repos: readonly string[]
  tasks: readonly TargetTask[]
  defaultRepo?: string
  defaultTarget?: ComposerDraft["target"]
  editing?: Automation
  onSubmit: (draft: ComposerDraft) => Promise<void> | void
}) {
  const { editing } = props
  const { auto, common } = useCopy()
  const tr = useCronTranslate()
  const intl = useLocale() === "zh" ? "zh-CN" : "en-US"
  const [draft, setDraft] = useState<ComposerDraft>(() => ({
    ...EMPTY_DRAFT,
    ...(props.defaultTarget ? { target: props.defaultTarget } : {}),
    ...(editing && {
      name: editing.name,
      prompt: editing.prompt,
      triggerMode: editing.schedule ? "schedule" : "event",
      schedule: editing.schedule ?? EMPTY_DRAFT.schedule,
    }),
    repo:
      props.repos.find((repo) => props.defaultRepo && repoKey(repo) === repoKey(props.defaultRepo)) ??
      props.repos[0] ??
      null,
  }))
  const [cell, setCell] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const refs = useRef<Record<string, HTMLElement | null>>({})
  const at = (name: string) => (el: HTMLElement | null) => {
    refs.current[name] = el
  }
  useEffect(() => refs.current.name?.focus(), [])
  const grow = useGrow(draft.prompt)

  const patch = (next: Partial<ComposerDraft>) => {
    setDraft((prev) => ({ ...prev, ...next }))
    setError(null)
  }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return
      e.preventDefault()
      e.stopImmediatePropagation()
      closeDialog()
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [])

  const triggerMode = draftTriggerMode(draft)
  const eventKind: AutomationEventKind = draft.eventKind ?? "ci_failed"
  const stepEventKind = (delta: number) => {
    const idx = AUTOMATION_EVENT_KINDS.indexOf(eventKind)
    const next = AUTOMATION_EVENT_KINDS[(idx + delta + AUTOMATION_EVENT_KINDS.length) % AUTOMATION_EVENT_KINDS.length]
    if (next) patch({ eventKind: next })
  }

  const commit = async () => {
    if (busy) return
    if (canSubmitDraft(draft)) {
      setBusy(true)
      setError(null)
      try {
        await props.onSubmit({
          name: draft.name.trim(),
          repo: draft.repo === null ? null : draft.repo.trim(),
          prompt: draft.prompt.trim(),
          triggerMode,
          schedule: draft.schedule.trim(),
          eventKind,
          eventFilter: (draft.eventFilter ?? "").trim(),
          ...(draft.target ? { target: draft.target } : {}),
        })
        closeDialog()
      } catch (err) {
        setError(errorText(err))
      } finally {
        setBusy(false)
      }
      return
    }
    const gap = firstIncompleteField(draft)
    if (gap) {
      refs.current[gap]?.focus()
      setError(Reflect.get(auto.missing, gap) as string)
    }
  }

  const targets =
    draft.repo === null ? [] : props.tasks.filter((task) => repoKey(task.repo) === repoKey(draft.repo ?? ""))
  const targetIndex = draft.target ? targets.findIndex((task) => task.id === draft.target?.taskId) + 1 : 0
  const pickTarget = (delta: number) => {
    const index = (targetIndex + delta + targets.length + 1) % (targets.length + 1)
    const task = targets[index - 1]
    patch({ target: task ? { kind: "existing-tab", taskId: task.id, tabId: "tab-1" } : undefined })
  }
  const places: readonly (string | null)[] = [null, ...props.repos]
  const pickRepo = (delta: number) => {
    const index = Math.min(Math.max(places.indexOf(draft.repo) + delta, 0), places.length - 1)
    const next = places[index]
    if (next !== undefined) patch({ repo: next, target: undefined })
  }
  const lists = (step: (delta: number) => void) => (e: KeyboardEvent) => {
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || composing(e)) return
    e.preventDefault()
    step(e.key === "ArrowDown" ? 1 : -1)
  }
  const nextOnEnter = (next: string) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" || composing(e)) return
    e.preventDefault()
    refs.current[next]?.focus()
  }
  const segments = splitCron(draft.schedule)
  const stepCell = (delta: 1 | -1) => {
    const segment = CRON_SEGMENTS[cell]
    if (segment)
      patch({ schedule: setSegment(draft.schedule, cell, stepSegment(segment, segments[cell] ?? "*", delta)) })
  }
  const scheduleKeys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === "ArrowLeft" || e.key === "h") setCell(moveSegmentCursor(cell, -1))
    else if (e.key === "ArrowRight" || e.key === "l") setCell(moveSegmentCursor(cell, 1))
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") stepCell(e.key === "ArrowUp" ? 1 : -1)
    else return
    e.preventDefault()
  }
  const preview = previewScheduleWith(draft.schedule, Date.now(), tr, intl)
  const described = capitalOr(describeCronWith(draft.schedule, tr))

  const title = editing ? t("pages.editRoutine") : auto.newTitle
  return (
    <div className={OVERLAY} onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <dialog open className={`${dialogClass(true)} ${KB_DRAWER}`} aria-label={title}>
        <div className={DIALOG_HEAD}>
          <h1 className={DIALOG_TITLE}>{title}</h1>
          <DialogClose onClick={closeDialog} />
        </div>
        <div className={DIALOG_BODY}>
          <label className={FIELD}>
            <span className={`${FIELD_LABEL}`}>{auto.fieldName}</span>
            <input
              ref={at("name")}
              className={INPUT}
              spellCheck={false}
              placeholder={auto.namePlaceholder}
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              onKeyDown={nextOnEnter(editing ? "prompt" : "repo")}
            />
          </label>
          {!editing && (
            <>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {auto.fieldRepo}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>↑/↓</span>
                </span>
                <SelectorField
                  fieldRef={at("repo")}
                  kind="list"
                  label={auto.fieldRepo}
                  className={`${CHIPS_ROW} flex-col items-start`}
                  onKeyDown={lists(pickRepo)}
                >
                  {places.map((repo) => (
                    <button
                      type="button"
                      key={repo ?? ""}
                      tabIndex={-1}
                      aria-selected={repo === draft.repo}
                      className={chipClass(repo === draft.repo)}
                      onClick={() => {
                        patch({ repo, target: undefined })
                        refs.current.repo?.focus()
                      }}
                    >
                      {repo === null ? t("rail.noProject") : projectLabel(repo, props.repos)}
                    </button>
                  ))}
                </SelectorField>
              </div>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {auto.fieldTarget}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>↑/↓</span>
                </span>
                <SelectorField
                  fieldRef={at("target")}
                  kind="list"
                  label={auto.fieldTarget}
                  onKeyDown={lists(pickTarget)}
                  onClick={() => pickTarget(1)}
                >
                  {draft.target ? (targets[targetIndex - 1]?.title ?? draft.target.taskId) : auto.targetFresh}
                </SelectorField>
              </div>
            </>
          )}
          {!editing && draft.target && (
            <label className={FIELD}>
              <span className={`${FIELD_LABEL}`}>{auto.fieldTargetTab}</span>
              <input
                ref={at("targetTab")}
                className={INPUT}
                spellCheck={false}
                value={draft.target.tabId}
                onChange={(e) => draft.target && patch({ target: { ...draft.target, tabId: e.target.value } })}
                onKeyDown={nextOnEnter("prompt")}
              />
            </label>
          )}
          <label className={FIELD}>
            <span className={`${FIELD_LABEL}`}>{auto.fieldPrompt}</span>
            <textarea
              ref={(el) => {
                refs.current.prompt = el
                grow(el)
              }}
              rows={1}
              className={`${INPUT} ${TEXTAREA}`}
              spellCheck={false}
              placeholder={auto.promptPlaceholder}
              value={draft.prompt}
              onChange={(e) => patch({ prompt: e.target.value })}
              onKeyDown={(e) =>
                e.shiftKey ||
                nextOnEnter(triggerMode === "schedule" ? "schedule" : editing ? "confirm" : "eventKind")(e)
              }
            />
          </label>
          {!editing && (
            <div className={FIELD}>
              <span className={`${FIELD_LABEL}`}>{auto.fieldTrigger}</span>
              <Segmented
                label={auto.fieldTrigger}
                value={triggerMode}
                picks={[
                  { value: "schedule" as const, label: auto.triggerSchedule },
                  { value: "event" as const, label: auto.triggerEvent },
                ]}
                onPick={(next) => patch({ triggerMode: next })}
              />
            </div>
          )}
          {triggerMode === "schedule" ? (
            <div className={FIELD}>
              <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                {auto.fieldSchedule}
                <span className={`keys-only text-muted-foreground ${KB_HINT}`}>←/→ ↑/↓</span>
              </span>
              <SelectorField
                fieldRef={at("schedule")}
                kind="cells"
                label={auto.fieldSchedule}
                className={RT_CRON}
                onKeyDown={scheduleKeys}
              >
                {CRON_SEGMENTS.map((segment, index) => (
                  <button
                    type="button"
                    key={segment}
                    tabIndex={-1}
                    className={rtCronCellClass(index === cell)}
                    onClick={() => {
                      setCell(index)
                      refs.current.schedule?.focus()
                    }}
                  >
                    {segments[index] ?? "*"}
                    <span>{auto.cronField[segment]}</span>
                  </button>
                ))}
              </SelectorField>
              <div className={RT_CRON_STEP}>
                {([-1, 1] as const).map((delta) => {
                  const field = auto.cronField[CRON_SEGMENTS[cell] ?? "minute"] ?? ""
                  return (
                    <button
                      type="button"
                      key={delta}
                      tabIndex={-1}
                      className={RT_CRON_STEP_BUTTON}
                      aria-label={t(delta < 0 ? "pages.cronDown" : "pages.cronUp", { field })}
                      onClick={() => {
                        stepCell(delta)
                        refs.current.schedule?.focus()
                      }}
                    >
                      <Mark is={delta < 0 ? "minus" : "plus"} />
                    </button>
                  )
                })}
              </div>
              {preview.kind === "ok" ? (
                <p className="font-sans text-meta text-success">
                  {described ? `${described}, ` : ""}
                  {preview.relative}, {preview.absolute}
                </p>
              ) : (
                <p className="font-sans text-meta text-destructive">
                  {preview.kind === "never" ? auto.cronNever : auto.cronInvalid}
                </p>
              )}
            </div>
          ) : editing ? null : (
            <>
              <div className={FIELD}>
                <span className={`${FIELD_LABEL} ${KB_LABEL}`}>
                  {auto.fieldEventKind}
                  <span className={`keys-only text-muted-foreground ${KB_HINT}`}>↑/↓</span>
                </span>
                <SelectorField
                  fieldRef={at("eventKind")}
                  kind="list"
                  label={auto.fieldEventKind}
                  onKeyDown={lists(stepEventKind)}
                  onClick={() => stepEventKind(1)}
                >
                  {auto.eventKind[eventKind]}
                </SelectorField>
              </div>
              <label className={FIELD}>
                <span className={`${FIELD_LABEL}`}>{auto.fieldEventFilter}</span>
                <input
                  ref={at("eventFilter")}
                  className={INPUT}
                  spellCheck={false}
                  placeholder={auto.eventFilterPlaceholder[eventKind]}
                  value={draft.eventFilter ?? ""}
                  onChange={(e) => patch({ eventFilter: e.target.value })}
                  onKeyDown={nextOnEnter("confirm")}
                />
              </label>
            </>
          )}
          <ErrorLine>{error}</ErrorLine>
          {!editing && (
            <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
              <Legend text={deviceHint(auto.composerLegend)} />
            </p>
          )}
          <div className={ACTIONS}>
            <button type="button" className={LINK} onClick={closeDialog}>
              {common.cancel}
            </button>
            <Button ref={at("confirm")} tone="primary" disabled={busy} onClick={() => void commit()}>
              {editing ? t("dialog.save") : capital(common.create)}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
