import { EMPTY_DRAFT, canSubmitDraft } from "@sma1lboy/rove-core/automations/automation-composer-core.ts"
import { describeCronWith, previewScheduleWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { useState } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botTab } from "./bots.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { errorMessage, fill, useCopy, useCronTranslate } from "./pages-kit.ts"
import { RoutineSchedule } from "./routine-composer.tsx"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL, TEXTAREA } from "./ui/form.ts"
import { useGrow } from "./ui/grow.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { ACTIONS, INPUT } from "./ui/text.ts"

interface Props {
  model: AppModel
  task: TaskRow
  tabs: readonly TabRow[]
  reload: () => void
}

export function BotScheduleButton(props: Props) {
  const open = () => {
    const { task, tabs, model } = props
    const selection = model.selection.get()
    const picked =
      selection.taskId === task.id && tabs.find((tab) => tab.kind === "engine" && tab.id === selection.tabId)
    const tabId = picked ? picked.id : botTab(tabs)
    dialog.set(<BotSchedule {...props} tabId={tabId} />)
  }
  return (
    <Button
      variant="pill"
      className="ml-auto text-accent! touch:min-h-8 active:scale-95 motion-reduce:active:scale-none"
      onClick={open}
    >
      {t("pages.newRoutine")}
    </Button>
  )
}

function BotSchedule({ model, task, tabId, reload }: Props & { tabId: string }) {
  const { auto, common } = useCopy()
  const tr = useCronTranslate()
  const intl = useLocale() === "zh" ? "zh-CN" : "en-US"
  const [draft, setDraft] = useState(() => ({
    ...EMPTY_DRAFT,
    repo: task.repo,
    target: { kind: "existing-tab" as const, taskId: task.id, tabId },
  }))
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const grow = useGrow(review ? "" : draft.prompt)
  const preview = previewScheduleWith(draft.schedule, Date.now(), tr, intl)
  const valid = canSubmitDraft(draft) && preview.kind === "ok"
  const create = async () => {
    if (!review || busy || !valid) return
    setBusy(true)
    setError("")
    const name = draft.name.trim()
    try {
      await model.client.request("routine.create", {
        repo: draft.repo,
        name,
        prompt: draft.prompt.trim(),
        schedule: draft.schedule,
        targetTask: draft.target.taskId,
        targetTab: draft.target.tabId,
      })
      reload()
      closeDialog()
      toast(t("bots.scheduled", { name, bot: task.label }), "success")
    } catch (err) {
      setError(fill(auto.createFailed, { error: errorMessage(err) }))
      setBusy(false)
    }
  }
  return (
    <DialogShell
      title={review ? t("bots.reviewSchedule") : auto.newTitle}
      aboveSheet
      onClose={busy ? () => {} : closeDialog}
    >
      <div key={String(review)} className={`${DIALOG_BODY} motion-safe:animate-blur-in`}>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{auto.fieldTarget}</span>
          <strong className="wrap-anywhere">
            {task.label} · {tabId}
          </strong>
        </div>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{auto.fieldName}</span>
          {review ? (
            <span className="wrap-anywhere">{draft.name.trim()}</span>
          ) : (
            <input
              aria-label={auto.fieldName}
              className={INPUT}
              placeholder={auto.namePlaceholder}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          )}
        </div>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{auto.fieldPrompt}</span>
          {review ? (
            <span className="whitespace-pre-wrap wrap-anywhere">{draft.prompt.trim()}</span>
          ) : (
            <textarea
              aria-label={auto.fieldPrompt}
              ref={grow}
              className={`${INPUT} ${TEXTAREA}`}
              placeholder={auto.promptPlaceholder}
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
            />
          )}
        </div>
        {review ? (
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{auto.triggerSchedule}</span>
            <span>{describeCronWith(draft.schedule, tr) ?? draft.schedule}</span>
            {preview.kind === "ok" && (
              <span className="text-success">
                {preview.relative}, {preview.absolute}
              </span>
            )}
          </div>
        ) : (
          <RoutineSchedule
            alwaysShowSteps
            schedule={draft.schedule}
            onChange={(schedule) => setDraft({ ...draft, schedule })}
          />
        )}
        {error && (
          <p role="alert" className="text-error wrap-anywhere">
            {error}
          </p>
        )}
        <div className={ACTIONS}>
          <Button variant="link" onClick={closeDialog} disabled={busy}>
            {common.cancel}
          </Button>
          {review && (
            <Button
              variant="action"
              disabled={busy}
              onClick={() => {
                setError("")
                setReview(false)
              }}
            >
              {t("bots.editSchedule")}
            </Button>
          )}
          {review ? (
            <Button variant="filled" disabled={!valid || busy} onClick={create}>
              {busy ? common.loading : t("bots.create")}
            </Button>
          ) : (
            <Button variant="filled" disabled={!valid} onClick={() => setReview(true)}>
              {t("bots.reviewSchedule")}
            </Button>
          )}
        </div>
      </div>
    </DialogShell>
  )
}
