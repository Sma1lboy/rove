import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { archiveFlow } from "../sessions/task-flows.tsx"
import { tc } from "../shell/tui-copy.ts"
import { TranscriptView } from "../transcript/transcript-view.tsx"
import { CHAT_BAR } from "../ui/chat/transcript.ts"

export function ArchivedPane({ model, task }: { model: AppModel; task: TaskRow }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col pt-2">
      <div className={CHAT_BAR}>
        <span className="text-warning">{t("workspace.archived")}</span>
        <span className="flex-1" />
        <Button tone="primary" onClick={() => void archiveFlow(model, task)}>
          {tc("tasks", "menu.unarchive")}
        </Button>
      </div>
      <TranscriptView model={model} task={task} active />
    </div>
  )
}
