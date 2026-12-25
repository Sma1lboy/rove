import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { PANE_INSET } from "../ui/shell/pane.tsx"
import { TONE } from "../ui/status/tone.ts"

const MAX = 3

export function AutoFixLine({ model, task }: { model: AppModel; task: TaskRow }) {
  useLocale()
  const state = task.autoFixCi
  const set = (enabled: boolean) =>
    void model.client
      .request("task.autoFixCi", { taskId: task.id, enabled })
      .catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
  return (
    <div
      className={`flex min-h-6 items-center gap-2 pb-2 font-sans text-meta touch:min-h-11 ${PANE_INSET}`}
      title={t("files.autoFix.hint")}
    >
      <span className={`min-w-0 flex-1 truncate ${state?.stopped ? TONE.attention : "text-muted-foreground"}`}>
        {state
          ? t(state.stopped ? "files.autoFix.stopped" : "files.autoFix.count", { n: state.attempts, max: MAX })
          : t("files.autoFix.on")}
      </span>
      <Switch on={!!state} aria-label={t("files.autoFix.on")} onClick={() => set(!state)} />
    </div>
  )
}
