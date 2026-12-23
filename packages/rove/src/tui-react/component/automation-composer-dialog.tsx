/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { sidebarProjectLabel } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { useState } from "react"
import {
  AUTOMATION_EVENT_KINDS,
  type AutomationEventKind,
  type ComposerDraft,
  type ComposerField,
  type ComposerTriggerMode,
  EMPTY_DRAFT,
  canSubmitDraft,
  draftTriggerMode,
  firstIncompleteField,
  nextComposerField,
  previewSchedule,
} from "../../tui/component/automation-composer"
import {
  CRON_SEGMENTS,
  describeCron,
  moveSegmentCursor,
  setSegment,
  splitCron,
  stepSegment,
} from "../../tui/component/cron-segments"
import { clampCursor, windowAround } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { type Binding, useBindings } from "../lib/keymap"
import { useFormDraft } from "../lib/use-form-draft"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { DialogBody } from "../ui/dialog-body"
import { DialogActions, DialogField, DialogFooter, DialogHeader, DialogSection } from "../ui/dialog-parts"
import { INPUT_SCROLL } from "../ui/input-scroll"
import { FailureHint } from "./failure-hint"
import { PickerList } from "./new-task-dialog/picker-list"

type TargetTask = { readonly id: string; readonly title: string; readonly repo: string }

export interface AutomationComposerResult extends ComposerDraft {}

function buildComposerBindings(ctx: {
  field: ComposerField
  draft: ComposerDraft
  projectless: boolean
  triggerMode: ComposerTriggerMode
  repoCursor: number
  segmentCursor: number
  segmentValues: readonly string[]
  setField: (fn: (f: ComposerField) => ComposerField) => void
  toggleTriggerMode: () => void
  stepEventKind: (delta: number) => void
  pickTarget: (delta: number) => void
  pickRepoAt: (index: number) => void
  setSegmentCursor: (fn: (c: number) => number) => void
  patch: (next: Partial<ComposerDraft>) => void
  commit: () => void
}): Binding[] {
  const { field, draft, projectless, triggerMode, repoCursor, segmentCursor, segmentValues, patch } = ctx
  const stepCron = (delta: 1 | -1) => {
    const seg = CRON_SEGMENTS[segmentCursor]
    if (!seg) return
    patch({
      schedule: setSegment(draft.schedule, segmentCursor, stepSegment(seg, segmentValues[segmentCursor] ?? "*", delta)),
    })
  }
  return [
    {
      key: "tab",
      cmd: () => ctx.setField((f) => nextComposerField(f, 1, Boolean(draft.target), projectless, triggerMode)),
    },
    {
      key: "shift+tab",
      cmd: () => ctx.setField((f) => nextComposerField(f, -1, Boolean(draft.target), projectless, triggerMode)),
    },
    ...(field === "triggerMode"
      ? ["left", "right", "up", "down", "space"].map((key) => ({ key, cmd: ctx.toggleTriggerMode }))
      : []),
    ...(field === "eventKind"
      ? [
          { key: "left", cmd: () => ctx.stepEventKind(-1) },
          { key: "right", cmd: () => ctx.stepEventKind(1) },
          { key: "up", cmd: () => ctx.stepEventKind(-1) },
          { key: "down", cmd: () => ctx.stepEventKind(1) },
        ]
      : []),
    ...(field === "target"
      ? [
          { key: "up", cmd: () => ctx.pickTarget(-1) },
          { key: "down", cmd: () => ctx.pickTarget(1) },
        ]
      : []),
    ...(field === "repo"
      ? [
          { key: "up", cmd: () => ctx.pickRepoAt(repoCursor - 1) },
          { key: "down", cmd: () => ctx.pickRepoAt(repoCursor + 1) },
        ]
      : []),
    ...(field === "schedule"
      ? [
          { key: "left", cmd: () => ctx.setSegmentCursor((c) => moveSegmentCursor(c, -1)) },
          { key: "right", cmd: () => ctx.setSegmentCursor((c) => moveSegmentCursor(c, 1)) },
          { key: "h", cmd: () => ctx.setSegmentCursor((c) => moveSegmentCursor(c, -1)) },
          { key: "l", cmd: () => ctx.setSegmentCursor((c) => moveSegmentCursor(c, 1)) },
          { key: "up", cmd: () => stepCron(1) },
          { key: "down", cmd: () => stepCron(-1) },
        ]
      : []),
    ...(field === "confirm" ? [{ key: "return", cmd: ctx.commit }] : []),
  ]
}

function ComposerTriggerFields(props: {
  triggerMode: ComposerTriggerMode
  field: ComposerField
  draft: ComposerDraft
  segmentCursor: number
  segmentValues: readonly string[]
  eventKind: AutomationEventKind
  preview: ReturnType<typeof previewSchedule>
  setField: (field: ComposerField) => void
  selectSegment: (index: number) => void
  stepEventKind: (delta: number) => void
  patch: (next: Partial<ComposerDraft>) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const { triggerMode, field, draft, segmentCursor, segmentValues, eventKind, preview, setField, patch } = props
  if (triggerMode === "schedule") {
    return (
      <DialogSection
        label={t("automations.fieldSchedule")}
        focused={field === "schedule"}
        hint="←/→ ↑/↓"
        onPress={() => setField("schedule")}
      >
        <DialogField focused={field === "schedule"}>
          <box flexDirection="row" gap={2}>
            {CRON_SEGMENTS.map((segment, index) => {
              const activeCell = field === "schedule" && index === segmentCursor
              return (
                <box key={segment} flexDirection="column" onMouseUp={() => props.selectSegment(index)}>
                  <text
                    fg={activeCell ? theme.primary : theme.text}
                    attributes={activeCell ? TextAttributes.BOLD | TextAttributes.UNDERLINE : undefined}
                    wrapMode="none"
                  >
                    {segmentValues[index] ?? "*"}
                  </text>
                  <text fg={activeCell ? theme.textMuted : theme.borderSubtle} wrapMode="none">
                    {t(`automations.cronField.${segment}`)}
                  </text>
                </box>
              )
            })}
          </box>
          {preview.kind === "ok" ? (
            <text fg={theme.success} wrapMode="none">
              {`${describeCron(draft.schedule) ?? ""}${describeCron(draft.schedule) ? " · " : ""}${preview.relative} · ${preview.absolute}`}
            </text>
          ) : (
            <text fg={theme.error} wrapMode="none">
              {preview.kind === "never" ? t("automations.cronNever") : t("automations.cronInvalid")}
            </text>
          )}
        </DialogField>
      </DialogSection>
    )
  }
  return (
    <>
      <DialogSection
        label={t("automations.fieldEventKind")}
        focused={field === "eventKind"}
        hint="↑/↓"
        onPress={() => setField("eventKind")}
      >
        <DialogField focused={field === "eventKind"}>
          <text
            fg={theme.text}
            onMouseUp={() => {
              setField("eventKind")
              props.stepEventKind(1)
            }}
          >
            {t(`automations.eventKind.${eventKind}`)}
          </text>
        </DialogField>
      </DialogSection>

      <DialogSection
        label={t("automations.fieldEventFilter")}
        focused={field === "eventFilter"}
        onPress={() => setField("eventFilter")}
      >
        <DialogField focused={field === "eventFilter"}>
          <input
            {...INPUT_SCROLL}
            value={draft.eventFilter ?? ""}
            placeholder={t(`automations.eventFilterPlaceholder.${eventKind}`)}
            focused={field === "eventFilter"}
            onMouseUp={() => setField("eventFilter")}
            onInput={(v: string) => patch({ eventFilter: v })}
            onSubmit={() => setField("confirm")}
          />
        </DialogField>
      </DialogSection>
    </>
  )
}

export const NEW_ROUTINE_DRAFT = "routine/new"

function AutomationComposerView(props: {
  repos: readonly string[]
  tasks: readonly TargetTask[]
  defaultRepo?: string
  onSubmit: (draft: AutomationComposerResult) => void
  onCancel: () => void
}) {
  const { theme } = useTheme()
  const dialog = useDialog()
  const t = useT()
  const padX = useDialogPaddingX()

  const initialRepo = props.defaultRepo ?? props.repos[0] ?? null
  const form = useFormDraft<ComposerDraft>(NEW_ROUTINE_DRAFT, { ...EMPTY_DRAFT, repo: initialRepo })
  const draft = form.now
  const [field, setField] = useState<ComposerField>("name")
  const [repoCursor, setRepoCursor] = useState(() => {
    const at = props.repos.findIndex((repo) => samePath(repo, draft.repo ?? undefined))
    return at >= 0 ? at + 1 : 0
  })
  const [error, setError] = useState<string | null>(null)
  const [segmentCursor, setSegmentCursor] = useState(0)
  const segmentValues = splitCron(draft.schedule)
  const selectSegment = (index: number): void => {
    setField("schedule")
    setSegmentCursor(Math.min(Math.max(index, 0), CRON_SEGMENTS.length - 1))
  }

  const cancel = (): void => {
    props.onCancel()
    dialog.clear()
  }

  const patch = (next: Partial<ComposerDraft>): void => {
    form.patch(next)
    setError(null)
  }

  const pickRepoAt = (index: number): void => {
    const at = clampCursor(index, props.repos.length + 1)
    setRepoCursor(at)
    patch({ repo: at === 0 ? null : (props.repos[at - 1] ?? null), target: undefined })
  }

  const triggerMode = draftTriggerMode(draft)
  const eventKind: AutomationEventKind = draft.eventKind ?? "ci_failed"
  const toggleTriggerMode = (): void => {
    patch({ triggerMode: triggerMode === "schedule" ? "event" : "schedule" })
  }
  const stepEventKind = (delta: number): void => {
    const idx = AUTOMATION_EVENT_KINDS.indexOf(eventKind)
    const next = AUTOMATION_EVENT_KINDS[(idx + delta + AUTOMATION_EVENT_KINDS.length) % AUTOMATION_EVENT_KINDS.length]
    if (next) patch({ eventKind: next })
  }

  function commit(): void {
    if (canSubmitDraft(draft)) {
      props.onSubmit({
        name: draft.name.trim(),
        repo: draft.repo === null ? null : draft.repo.trim(),
        prompt: draft.prompt.trim(),
        triggerMode,
        schedule: draft.schedule.trim(),
        eventKind,
        eventFilter: (draft.eventFilter ?? "").trim(),
        ...(draft.target ? { target: draft.target } : {}),
      })
      dialog.clear()
      return
    }
    const gap = firstIncompleteField(draft)
    if (gap) {
      setField(gap)
      setError(t(`automations.missing.${gap}`))
    }
  }

  const preview = previewSchedule(draft.schedule, Date.now())
  const repoWindow = windowAround(["", ...props.repos], repoCursor)
  const repoRows = repoWindow.items.map((repo, index) => ({
    key: repo || "~no-project",
    body: repo === "" ? t("automations.noProject") : sidebarProjectLabel(repo, props.repos),
    accent: repoWindow.start + index === repoCursor,
  }))

  const projectless = draft.repo === null
  const targets = draft.repo === null ? [] : props.tasks.filter((task) => samePath(task.repo, draft.repo ?? undefined))
  const targetCursor = draft.target ? targets.findIndex((task) => task.id === draft.target?.taskId) + 1 : 0
  function pickTarget(delta: number): void {
    const index = (targetCursor + delta + targets.length + 1) % (targets.length + 1)
    const task = targets[index - 1]
    patch({ target: task ? { kind: "existing-tab", taskId: task.id, tabId: "tab-1" } : undefined })
  }
  const targetLabel = draft.target
    ? (targets[targetCursor - 1]?.title ?? draft.target.taskId)
    : t("automations.targetFresh")

  useBindings(() => ({
    bindings: buildComposerBindings({
      field,
      draft,
      projectless,
      triggerMode,
      repoCursor,
      segmentCursor,
      segmentValues,
      setField,
      toggleTriggerMode,
      stepEventKind,
      pickTarget,
      pickRepoAt,
      setSegmentCursor,
      patch,
      commit,
    }),
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} flexShrink={1} overflow="hidden">
      <DialogHeader title={t("automations.newTitle")} onClose={() => cancel()} />
      <DialogBody>
        <DialogSection label={t("automations.fieldName")} focused={field === "name"} onPress={() => setField("name")}>
          <DialogField focused={field === "name"}>
            <input
              {...INPUT_SCROLL}
              value={draft.name}
              placeholder={t("automations.namePlaceholder")}
              focused={field === "name"}
              onMouseUp={() => setField("name")}
              onInput={(v: string) => patch({ name: v })}
              onSubmit={() => setField(nextComposerField("name"))}
            />
          </DialogField>
        </DialogSection>

        <DialogSection
          label={t("automations.fieldRepo")}
          focused={field === "repo"}
          hint="↑/↓"
          onPress={() => setField("repo")}
        >
          <DialogField focused={field === "repo"}>
            <PickerList
              window={repoWindow}
              cursor={repoCursor}
              focused={field === "repo"}
              rows={repoRows}
              onPick={pickRepoAt}
            />
          </DialogField>
        </DialogSection>

        {projectless ? null : (
          <DialogSection
            label={t("automations.fieldTarget")}
            focused={field === "target"}
            hint="↑/↓"
            onPress={() => setField("target")}
          >
            <DialogField focused={field === "target"}>
              <text
                fg={theme.text}
                onMouseUp={() => {
                  setField("target")
                  pickTarget(1)
                }}
              >
                {targetLabel}
              </text>
            </DialogField>
          </DialogSection>
        )}
        {draft.target ? (
          <DialogSection
            label={t("automations.fieldTargetTab")}
            focused={field === "targetTab"}
            onPress={() => setField("targetTab")}
          >
            <DialogField focused={field === "targetTab"}>
              <input
                {...INPUT_SCROLL}
                value={draft.target.tabId}
                focused={field === "targetTab"}
                onMouseUp={() => setField("targetTab")}
                onInput={(tabId: string) => {
                  if (draft.target) patch({ target: { ...draft.target, tabId } })
                }}
                onSubmit={() => setField("prompt")}
              />
            </DialogField>
          </DialogSection>
        ) : null}

        <DialogSection
          label={t("automations.fieldPrompt")}
          focused={field === "prompt"}
          onPress={() => setField("prompt")}
        >
          <DialogField focused={field === "prompt"}>
            <input
              {...INPUT_SCROLL}
              value={draft.prompt}
              placeholder={t("automations.promptPlaceholder")}
              focused={field === "prompt"}
              onMouseUp={() => setField("prompt")}
              onInput={(v: string) => patch({ prompt: v })}
              onSubmit={() => setField(nextComposerField("prompt", 1, Boolean(draft.target), projectless, triggerMode))}
            />
          </DialogField>
        </DialogSection>

        <DialogSection
          label={t("automations.fieldTrigger")}
          focused={field === "triggerMode"}
          hint="←/→"
          onPress={() => setField("triggerMode")}
        >
          <DialogField focused={field === "triggerMode"}>
            <box flexDirection="row" gap={2}>
              {(["schedule", "event"] as const).map((mode) => {
                const active = triggerMode === mode
                return (
                  <text
                    key={mode}
                    fg={active ? theme.primary : theme.textMuted}
                    attributes={active ? TextAttributes.BOLD : undefined}
                    onMouseUp={() => {
                      setField("triggerMode")
                      patch({ triggerMode: mode })
                    }}
                  >
                    {`${active ? "● " : "○ "}${t(mode === "schedule" ? "automations.triggerSchedule" : "automations.triggerEvent")}`}
                  </text>
                )
              })}
            </box>
          </DialogField>
        </DialogSection>

        <ComposerTriggerFields
          triggerMode={triggerMode}
          field={field}
          draft={draft}
          segmentCursor={segmentCursor}
          segmentValues={segmentValues}
          eventKind={eventKind}
          preview={preview}
          setField={setField}
          selectSegment={selectSegment}
          stepEventKind={stepEventKind}
          patch={patch}
        />
      </DialogBody>
      {error ? (
        <box flexShrink={0}>
          <text fg={theme.error} wrapMode="word">
            ※ {error}
          </text>
          <FailureHint />
        </box>
      ) : null}

      <DialogFooter>{t("automations.composerLegend")}</DialogFooter>
      <DialogActions label={t("common.create")} focused={field === "confirm"} onPress={() => commit()} />
    </box>
  )
}

export const AutomationComposer = {
  show(
    dialog: DialogContext,
    opts: { repos: readonly string[]; tasks?: readonly TargetTask[]; defaultRepo?: string },
  ): Promise<AutomationComposerResult | undefined> {
    return showDialog<AutomationComposerResult>(dialog, (resolve) => (
      <AutomationComposerView
        repos={opts.repos}
        tasks={opts.tasks ?? []}
        {...(opts.defaultRepo ? { defaultRepo: opts.defaultRepo } : {})}
        onSubmit={(draft) => resolve(draft)}
        onCancel={() => resolve(undefined)}
      />
    ))
  },
}
