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
import { ACTIONS, DIALOG_BODY, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { deviceHint, isTouch } from "../keys/key-hints.ts"
import { capital, capitalOr, projectLabel, repoKey, useCopy, useCronTranslate } from "../mods/pages-kit.ts"
import { composing } from "../terminal/composer/ime.ts"
import { closeDialog } from "../ui.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { KB_GROUP, KB_HINT, KB_LABEL, KB_LEGEND } from "../ui/pages/kanban.ts"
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
  const triggerMode = draftTriggerMode(draft)
  const eventKind: AutomationEventKind = draft.eventKind ?? "ci_failed"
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
    <DialogShell title={title} wide>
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
              <ChipRow
                chosenRef={at("repo")}
                label={auto.fieldRepo}
                flow="column"
                value={draft.repo ?? ""}
                onChange={(id) => patch({ repo: id || null, target: undefined })}
                choices={[null, ...props.repos].map((repo) => ({
                  id: repo ?? "",
                  label: repo === null ? t("rail.noProject") : projectLabel(repo, props.repos),
                }))}
              />
            </div>
            <div className={FIELD}>
              <span className={FIELD_LABEL}>{auto.fieldTarget}</span>
              <Select
                buttonRef={at("target")}
                label={auto.fieldTarget}
                value={draft.target?.taskId ?? ""}
                picks={[
                  { value: "", label: auto.targetFresh },
                  ...targets.map((task) => ({ value: task.id, label: task.title })),
                ]}
                onPick={(id) =>
                  patch({ target: id ? { kind: "existing-tab", taskId: id, tabId: "tab-1" } : undefined })
                }
              />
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
              isTouch() ||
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
            <div
              ref={at("schedule")}
              // biome-ignore lint/a11y/useSemanticElements: one tab stop for five cells, the arrows move between them
              role="group"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: same
              tabIndex={0}
              aria-label={auto.fieldSchedule}
              className={`${KB_GROUP} ${RT_CRON}`}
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
            </div>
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
              <ErrorLine>{preview.kind === "never" ? auto.cronNever : auto.cronInvalid}</ErrorLine>
            )}
          </div>
        ) : editing ? null : (
          <>
            <div className={FIELD}>
              <span className={FIELD_LABEL}>{auto.fieldEventKind}</span>
              <Select
                buttonRef={at("eventKind")}
                label={auto.fieldEventKind}
                value={eventKind}
                picks={AUTOMATION_EVENT_KINDS.map((kind) => ({ value: kind, label: auto.eventKind[kind] }))}
                onPick={(kind) => patch({ eventKind: kind })}
              />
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
          <Button variant="link" onClick={closeDialog}>
            {common.cancel}
          </Button>
          <Button ref={at("confirm")} tone="primary" disabled={busy} onClick={() => void commit()}>
            {editing ? t("dialog.save") : capital(common.create)}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}
