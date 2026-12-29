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
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { EngineSetChip } from "../engine-pick/engine-chip.tsx"
import { panelRows } from "../engine-pick/engine-rows.ts"
import { type EnginePins, setPins, useEngineSets } from "../engine-pick/engine-set.ts"
import { t } from "../i18n/index.ts"
import { deviceHint, isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { capital, projectLabel, repoKey, useCopy } from "../mods/pages-kit.ts"
import { useEngineChoice } from "../sessions/task-dialogs.tsx"
import { cancelForm, useFormDraft } from "../terminal/composer/form-draft.ts"
import { composing } from "../terminal/composer/ime.ts"
import { closeDialog } from "../ui.ts"
import { ChipRow } from "../ui/controls/chip-row.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { KB_HINT, KB_LABEL, KB_LEGEND } from "../ui/pages/kanban.ts"
import { ScheduleField, spaced } from "./routine-schedule.tsx"

export interface TargetTask {
  readonly id: string
  readonly title: string
  readonly repo: string
}

export function routineCreateArgs(draft: ComposerDraft, engine: RoutineEngine = {}) {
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
    ...(draft.target ? { targetTask: draft.target.taskId, targetTab: draft.target.tabId } : engine),
  }
}

export type RoutineEngine = EnginePins & { readonly engine?: string }

export function startingRepo(repos: readonly string[], current: string | null | undefined): string | null {
  if (current === null) return null
  return repos.find((repo) => current && repoKey(repo) === repoKey(current)) ?? repos[0] ?? null
}

const SHOWN_AT_FIELD = new Set(["name", "repo", "target", "targetTab", "prompt"])

export function RoutineComposer(props: {
  model: AppModel
  repos: readonly string[]
  tasks: readonly TargetTask[]
  defaultRepo?: string | null
  defaultTarget?: ComposerDraft["target"]
  bot?: string
  editing?: Automation
  startAt?: "name" | "schedule"
  onSubmit: (draft: ComposerDraft, engine: RoutineEngine) => Promise<void> | void
}) {
  const { editing, bot } = props
  const { auto, common } = useCopy()
  const key = `form/routine/${editing?.id ?? `new/${props.defaultTarget?.taskId ?? ""}`}`
  const form = useFormDraft<ComposerDraft>(key, {
    ...EMPTY_DRAFT,
    ...(props.defaultTarget ? { target: props.defaultTarget } : {}),
    ...(editing && {
      name: editing.name,
      prompt: editing.prompt,
      triggerMode: editing.schedule ? "schedule" : "event",
      schedule: editing.schedule ?? EMPTY_DRAFT.schedule,
    }),
    repo: startingRepo(props.repos, props.defaultRepo),
  })
  const draft = form.now
  const [engine, setEngine] = useState("")
  const offered = useEngineChoice(props.model).engines
  const engines = [{ id: "", name: t("enginePick.default"), bare: true }, ...panelRows(offered)]
  const sets = useEngineSets(engines, engine)
  const fresh = !editing && !draft.target
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [gap, setGap] = useState<string | null>(null)
  const refs = useRef<Record<string, HTMLElement | null>>({})
  const at = (name: string) => (el: HTMLElement | null) => {
    refs.current[name] = el
  }
  const { startAt = "name" } = props
  useEffect(() => refs.current[startAt]?.focus(), [startAt])
  const grow = useGrow(draft.prompt)

  const patch = (next: Partial<ComposerDraft>) => {
    form.patch(next)
    setError(null)
    setGap(null)
  }
  const triggerMode = bot ? "schedule" : draftTriggerMode(draft)
  const eventKind: AutomationEventKind = draft.eventKind ?? "ci_failed"
  const commit = async () => {
    if (busy) return
    if (canSubmitDraft(draft)) {
      setBusy(true)
      setError(null)
      try {
        const pick: RoutineEngine = fresh && engine ? { engine, ...setPins(sets.set) } : {}
        await props.onSubmit(
          {
            name: draft.name.trim(),
            repo: draft.repo === null ? null : draft.repo.trim(),
            prompt: draft.prompt.trim(),
            triggerMode,
            schedule: draft.schedule === editing?.schedule ? draft.schedule : spaced(draft.schedule),
            eventKind,
            eventFilter: (draft.eventFilter ?? "").trim(),
            ...(draft.target ? { target: draft.target } : {}),
          },
          pick,
        )
        if (pick.engine) sets.keep()
        form.clear()
        closeDialog()
      } catch (err) {
        setError(errorText(err))
      } finally {
        setBusy(false)
      }
      return
    }
    const missing = firstIncompleteField(draft)
    if (missing) {
      refs.current[missing]?.focus()
      setGap(missing)
      setError(Reflect.get(auto.missing, missing) as string)
    }
  }
  const note = (field: string) => gap === field && <ErrorLine as="span">{error}</ErrorLine>

  const targets =
    draft.repo === null ? [] : props.tasks.filter((task) => repoKey(task.repo) === repoKey(draft.repo ?? ""))
  const nextOnEnter = (next: string) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" || composing(e)) return
    e.preventDefault()
    refs.current[next]?.focus()
  }
  const title = editing ? t("pages.editRoutine") : bot ? t("bots.routineFor", { name: bot }) : auto.newTitle
  return (
    <DialogShell title={title} wide keeps>
      <div className={DIALOG_BODY}>
        <label className={FIELD}>
          <span className={`${FIELD_LABEL}`}>{auto.fieldName}</span>
          <input
            ref={at("name")}
            className={INPUT}
            spellCheck={false}
            placeholder={bot ? t("bots.routineNameHint") : auto.namePlaceholder}
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            onKeyDown={nextOnEnter(editing || bot ? "prompt" : "repo")}
          />
          {note("name")}
        </label>
        {!editing && !bot && (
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
              {note("repo")}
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
              {note("target")}
            </div>
          </>
        )}
        {fresh && (
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{t("enginePick.engine")}</span>
            <EngineSetChip engines={engines} sets={sets} onEngine={setEngine} look="form" />
          </div>
        )}
        {!editing && !bot && draft.target && (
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
            {note("targetTab")}
          </label>
        )}
        <label className={FIELD}>
          <span className={`${FIELD_LABEL}`}>{bot ? t("bots.routineDo") : auto.fieldPrompt}</span>
          <textarea
            ref={(el) => {
              refs.current.prompt = el
              grow(el)
            }}
            rows={1}
            className={`${INPUT} ${TEXTAREA}`}
            spellCheck={false}
            placeholder={bot ? t("bots.routineDoHint") : auto.promptPlaceholder}
            value={draft.prompt}
            onChange={(e) => patch({ prompt: e.target.value })}
            onKeyDown={(e) =>
              e.shiftKey ||
              isTouch() ||
              nextOnEnter(triggerMode === "schedule" ? "schedule" : editing ? "confirm" : "eventKind")(e)
            }
          />
          {note("prompt")}
        </label>
        {!editing && !bot && (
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
          <ScheduleField
            client={props.model.client}
            value={draft.schedule}
            paused={editing?.enabled === false}
            onChange={(schedule) => patch({ schedule })}
            fieldRef={at("schedule")}
          />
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
        <ErrorLine>{gap && SHOWN_AT_FIELD.has(gap) ? null : error}</ErrorLine>
        {!editing && (
          <p className={`touch:empty:hidden! text-muted-foreground ${KB_LEGEND}`}>
            <Legend text={deviceHint(auto.composerLegend)} />
          </p>
        )}
        <div className={ACTIONS}>
          <Button variant="link" onClick={() => cancelForm(key)}>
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
