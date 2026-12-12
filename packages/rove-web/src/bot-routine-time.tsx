import { describeCronWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { DialogShell, useSubmit } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { useCopy, useCronTranslate } from "./pages-kit.ts"
import { type RoutineTime, changedSchedule, saveRoutineTime } from "./routine-time.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { Swap } from "./ui/motion.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { ACTIONS, INPUT } from "./ui/text.ts"

interface Props {
  client: BridgeClient
  current: RoutineTime
  reload: () => void
}

export function ChangeRoutineTime(props: Props) {
  return (
    <Button
      variant="link"
      hit="none"
      className="ml-2 w-narrow:ml-0 w-narrow:min-h-11 w-narrow:px-3 w-narrow:text-left transition-transform duration-150 active:scale-97 motion-reduce:transition-none motion-reduce:active:scale-none"
      onClick={() => dialog.set(<TimeDialog {...props} />)}
    >
      {t("routineTime.change")}
    </Button>
  )
}

function TimeDialog({ client, current, reload }: Props) {
  const { auto, common } = useCopy()
  const tr = useCronTranslate()
  const [time, setTime] = useState(current.time)
  const { busy, error, setError, submit } = useSubmit()
  const next = changedSchedule(current, time)
  const { routine, bot } = current
  const describe = (value: string) => describeCronWith(value, tr) ?? value
  const save = () =>
    void submit(async () => {
      if (!(await saveRoutineTime(client, current, time))) {
        reload()
        throw new Error(t("routineTime.stale"))
      }
      reload()
      toast(t("routineTime.saved", { name: routine.name }), "success")
    })
  return (
    <DialogShell title={t("routineTime.change")} onClose={busy ? () => {} : closeDialog}>
      <div className={DIALOG_BODY}>
        <div className={FIELD}>
          <strong className="wrap-anywhere">{routine.name}</strong>
          <span className="text-muted wrap-anywhere">
            {[bot.label, routine.target?.tabId, !routine.enabled && auto.paused].filter(Boolean).join(" · ")}
          </span>
        </div>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("routineTime.host")}</span>
          <input
            type="time"
            className={INPUT}
            value={time}
            disabled={busy}
            onChange={(e) => {
              setTime(e.target.value)
              setError(null)
            }}
          />
        </label>
        <div className="flex flex-col gap-1 wrap-anywhere" aria-live="polite">
          <span className="text-muted">{t("routineTime.before", { schedule: describe(current.schedule) })}</span>
          {next && (
            <Swap on={next} className="text-ink">
              {t("routineTime.after", { schedule: describe(next) })}
            </Swap>
          )}
        </div>
        {error && (
          <p role="alert" className="text-error wrap-anywhere">
            {error}
          </p>
        )}
        <div className={ACTIONS}>
          <Button variant="link" disabled={busy} onClick={closeDialog}>
            {common.cancel}
          </Button>
          <Button variant="filled" disabled={!next || busy} onClick={save}>
            {busy ? common.loading : t("dialog.save")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}
