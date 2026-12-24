import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { worktreeGone } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { useNarrow } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { TermComposer } from "../terminal/composer/term-composer.tsx"
import { useEngineTab } from "../transcript/screen-chat.ts"
import { TranscriptView } from "../transcript/transcript-view.tsx"
import { CHAT_BAR } from "../ui/chat/transcript.ts"
import { PHONE_ACTION_ROW } from "../ui/phone/phone.tsx"

export function RestingPane({ model, task }: { model: AppModel; task: TaskRow }) {
  const tab = useEngineTab(model, task.id)
  const gone = !task.archived && worktreeGone(task)
  const narrow = useNarrow()
  const reopen = () => model.select(task.id, null, true)
  const archive = () => void archiveFlow(model, task)
  const archiveLabel = tc("tasks", gone ? "menu.archive" : "menu.unarchive")
  const idle = !task.archived && !gone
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
        {!narrow && gone && <Button onClick={reopen}>{t("workspace.reopenWorktree")}</Button>}
        {!narrow && (
          <Button tone="primary" disabled={idle} onClick={archive}>
            {archiveLabel}
          </Button>
        )}
      </div>
      <TranscriptView
        model={model}
        task={task}
        active
        footer={
          <>
            {narrow && (
              <div className={PHONE_ACTION_ROW}>
                <PhoneActions
                  actions={[
                    ...(gone ? [{ label: t("workspace.reopenWorktree"), onClick: reopen }] : []),
                    { label: archiveLabel, tone: "accent", disabled: idle, onClick: archive },
                  ]}
                />
              </div>
            )}
            {tab && (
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
            )}
          </>
        }
      />
    </div>
  )
}
