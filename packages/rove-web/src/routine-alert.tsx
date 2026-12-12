import {
  type Automation,
  type AutomationRun,
  automationRunNeedsAttention,
} from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { t } from "./i18n/index.ts"
import { runErrorText } from "./routine-run-text.ts"
import { openRoutineDetail } from "./ui.ts"
import { BOT_LINE_META, BOT_LINE_ROW, BOT_LINE_TEXT, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"

export function RoutineAlert({ routine, issue }: { routine: { id: string; name: string }; issue: string }) {
  return (
    <Button
      variant="row"
      className={`${BOT_LINE_ROW} active:scale-97 motion-reduce:active:scale-none`}
      onClick={() => openRoutineDetail(routine.id)}
    >
      <span className={BOT_ROW_TEXT}>
        <span className={BOT_LINE_TEXT} title={routine.name}>
          {routine.name}
        </span>
        <span className="text-meta text-warning">{issue}</span>
      </span>
      <span className={BOT_LINE_META}>
        {t("pages.routineDetails")}
        <Chevron right />
      </span>
    </Button>
  )
}

export function RoutineRecovery({
  routine,
  last,
  targetTitle,
}: {
  routine: Automation
  last?: AutomationRun
  targetTitle?: string
}) {
  if (!last || last.automationId !== routine.id || !automationRunNeedsAttention(last.status)) return null
  const reason = last.error ? runErrorText(last.error).summary : last.blocked?.detail
  const hint = routine.target
    ? t("pages.routineCheckTab", { task: targetTitle ?? routine.target.taskId, tab: routine.target.tabId })
    : t(routine.script ? "pages.routineCheckScript" : "pages.routineCheckEngine")
  return (
    <div className="space-y-1 text-body wrap-anywhere">
      {reason && <p className="m-0 line-clamp-2 text-warning">{reason}</p>}
      <p className="m-0 text-muted">
        {hint}
        {routine.precheck && ` ${t("pages.routinePrecheckWarning")}`}
      </p>
    </div>
  )
}
