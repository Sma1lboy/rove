import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"
import { t } from "../../i18n/index.ts"
import { clock } from "../../lib/when.ts"
import type { AppModel } from "../../model.ts"
import { useSelector } from "../../store.ts"
import { openNewSessionFrom, toast } from "../../ui.ts"

export function UsageLimit(props: {
  readonly model: AppModel
  readonly taskId: string
  readonly tabId: string
  readonly onDismiss?: () => void
}) {
  const { model, taskId, tabId } = props
  const [resuming, setResuming] = useState(false)
  const resumeAt = useSelector(
    model.tasks,
    (all) => all?.attention.find((row) => row.taskId === taskId && row.state === "rate_limited")?.resumeAt,
  )
  return (
    <>
      <span>{resumeAt ? t("workspace.usageLimitUntil", { time: clock(resumeAt) }) : t("workspace.usageLimit")}</span>
      <Button variant="link" hit="tight" onClick={() => openNewSessionFrom({ handoff: { taskId, tabId } })}>
        {t("menu.continueEngine")}
      </Button>
      <Button
        variant="link"
        hit="tight"
        disabled={resuming}
        onClick={() => {
          setResuming(true)
          model.client
            /* act-ok: 3 resume button has busy */
            .request("task.resumeQuota", { taskId })
            .catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
            .finally(() => setResuming(false))
        }}
      >
        {resuming ? t("workspace.resumingQuota") : t("workspace.resumeQuota")}
      </Button>
      <Button variant="link" hit="tight" onClick={props.onDismiss}>
        {t("workspace.dismiss")}
      </Button>
    </>
  )
}
