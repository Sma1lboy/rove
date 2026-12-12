import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { BridgeClient } from "./bridge.ts"
import { DialogShell, useSubmit } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { useCopy } from "./pages-kit.ts"
import { PROMPT_LIMIT, canEditPrompt, promptBot, savePrompt } from "./routine-prompt.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL, TEXTAREA } from "./ui/form.ts"
import { useGrow } from "./ui/grow.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { ACTIONS, BRIEF, INPUT } from "./ui/text.ts"

interface Props {
  client: BridgeClient
  routine: Automation
  reload: () => void
}

export function EditRoutinePrompt({ tasks, ...props }: Props & { tasks: readonly TaskRow[] }) {
  const bot = promptBot(props.routine, tasks)
  if (!bot) return null
  return (
    <Button
      variant="link"
      hit="none"
      className="self-start w-narrow:self-stretch w-narrow:text-left w-narrow:min-h-11 w-narrow:px-3 transition-transform duration-150 active:scale-97 motion-reduce:active:scale-none motion-reduce:transition-none"
      onClick={() => dialog.set(<PromptDialog {...props} bot={bot} />)}
    >
      {t("routinePrompt.edit")}
    </Button>
  )
}

function PromptDialog({ bot, client, routine, reload }: Props & { bot: TaskRow }) {
  const { auto, common } = useCopy()
  const [draft, setDraft] = useState(routine.prompt)
  const [review, setReview] = useState(false)
  const [stale, setStale] = useState(false)
  const { busy, error, setError, submit } = useSubmit()
  const grow = useGrow(review ? "" : draft)
  const save = () =>
    void submit(async () => {
      if (!(await savePrompt(client, routine, draft))) {
        setStale(true)
        reload()
        throw new Error(t("routinePrompt.stale"))
      }
      reload()
      toast(t("routinePrompt.saved", { name: routine.name }), "success")
    })
  return (
    <DialogShell
      title={t(review ? "routinePrompt.review" : "routinePrompt.edit")}
      wide
      onClose={busy ? () => {} : closeDialog}
    >
      <div key={String(review)} className={`${DIALOG_BODY} motion-safe:animate-blur-in`}>
        <div className={FIELD}>
          <strong className="wrap-anywhere">{routine.name}</strong>
          <span className="text-muted wrap-anywhere">
            {[bot.label, routine.target?.tabId, !routine.enabled && auto.paused].filter(Boolean).join(" · ")}
          </span>
        </div>
        {review ? (
          <>
            <div className={FIELD}>
              <span className={FIELD_LABEL}>{t("routinePrompt.before")}</span>
              <p className={BRIEF}>{routine.prompt}</p>
            </div>
            <div className={FIELD}>
              <span className={FIELD_LABEL}>{t("routinePrompt.after")}</span>
              <p className={BRIEF}>{draft}</p>
            </div>
          </>
        ) : (
          <label className={FIELD}>
            <span className={FIELD_LABEL}>{t("pages.routinePrompt")}</span>
            <textarea
              className={`${INPUT} ${TEXTAREA}`}
              ref={grow}
              rows={5}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
        )}
        {draft.length > PROMPT_LIMIT && (
          <p role="alert" className="text-error">
            {t("routinePrompt.limit", { count: PROMPT_LIMIT })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-error wrap-anywhere">
            {error}
          </p>
        )}
        <div className={ACTIONS}>
          <Button variant="link" disabled={busy} onClick={closeDialog}>
            {common.cancel}
          </Button>
          {review ? (
            <>
              <Button
                variant="action"
                disabled={busy}
                onClick={() => {
                  if (!stale) setError(null)
                  setReview(false)
                }}
              >
                {t("routinePrompt.back")}
              </Button>
              <Button variant="filled" disabled={busy || stale} onClick={save}>
                {busy ? common.loading : t("dialog.save")}
              </Button>
            </>
          ) : (
            <Button
              variant="filled"
              disabled={stale || !canEditPrompt(routine.prompt, draft)}
              onClick={() => setReview(true)}
            >
              {t("routinePrompt.review")}
            </Button>
          )}
        </div>
      </div>
    </DialogShell>
  )
}
