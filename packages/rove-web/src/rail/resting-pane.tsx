import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { worktreeGone } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { archiveFlow } from "../sessions/task-flows.tsx"
import { tc } from "../shell/tui-copy.ts"
import { TermComposer } from "../terminal/composer/term-composer.tsx"
import { useEngineTab } from "../transcript/screen-chat.ts"
import { TranscriptView } from "../transcript/transcript-view.tsx"
import { CHAT_BAR } from "../ui/chat/transcript.ts"

export function RestingPane({ model, task }: { model: AppModel; task: TaskRow }) {
  const tab = useEngineTab(model, task.id)
  const gone = !task.archived && worktreeGone(task)
  return (
    <div className="flex min-w-0 flex-1 flex-col pt-2">
      <div className={CHAT_BAR}>
        {gone ? (
          <span className="min-w-0 py-1.5 text-muted-foreground">
            {t("workspace.worktreeGone", { branch: task.branch })}
          </span>
        ) : (
          <span className="text-warning">{t("workspace.archived")}</span>
        )}
        <span className="flex-1" />
        {gone && <Button onClick={() => model.select(task.id, null, true)}>{t("workspace.reopenWorktree")}</Button>}
        <Button tone="primary" disabled={!task.archived && !gone} onClick={() => void archiveFlow(model, task)}>
          {tc("tasks", gone ? "menu.archive" : "menu.unarchive")}
        </Button>
      </div>
      <TranscriptView
        model={model}
        task={task}
        active
        footer={
          tab && (
            <TermComposer
              key={tab}
              model={model}
              taskId={task.id}
              tabId={tab}
              inPackage={{ placeholder: t(gone ? "layout.composerGone" : "layout.composerArchived") }}
              faint
              chat
              lead
            />
          )
        }
      />
    </div>
  )
}
