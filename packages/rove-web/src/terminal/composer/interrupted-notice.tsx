import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { t } from "../../i18n/index.ts"
import { updateEpisode } from "../../inbox/inbox-open.ts"
import { interruptedText, isResuming, useInterrupted, useResumeInterrupted } from "../../inbox/interrupted.ts"
import type { AppModel } from "../../model.ts"
import { INTERRUPTED_NOTICE } from "../../ui/shell/shell.ts"

export function InterruptedNotice({
  model,
  taskId,
  tabId,
}: { readonly model: AppModel; readonly taskId: string; readonly tabId: string }) {
  const row = useInterrupted(model, taskId, tabId)
  const { busy, resume } = useResumeInterrupted(model)
  if (!row) return null
  const resuming = busy || isResuming(row)
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={`m-1 ${INTERRUPTED_NOTICE}`} role="status">
        <span className="min-w-0 flex-1">{interruptedText(row)}</span>
        <Button variant="link" hit="tight" disabled={resuming} onClick={() => void resume({ taskId, tabId })}>
          {t(resuming ? "workspace.continuing" : "workspace.continue")}
        </Button>
        {!resuming && (
          <Button variant="link" hit="tight" onClick={() => void updateEpisode(model, row, "handle")}>
            {t("workspace.dismiss")}
          </Button>
        )}
      </div>
    </Arrive>
  )
}
