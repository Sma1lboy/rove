import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"
import { chatsAsBot } from "../../bots/bots.ts"
import { t } from "../../i18n/index.ts"
import { updateEpisode } from "../../inbox/inbox-open.ts"
import { interruptedText, isAuto, isResuming, useInterrupted, useResumeInterrupted } from "../../inbox/interrupted.ts"
import { useRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { useNarrow } from "../../shell/layout.ts"
import { useStore } from "../../store.ts"
import { liveKey } from "../../transcript/headless-live.ts"
import { useEngineStarting } from "../../transcript/live/engine-start.ts"
import { toast } from "../../ui.ts"
import { INTERRUPTED_NOTICE } from "../../ui/shell/shell.ts"
import { EngineFailure, startFailureOf, useTabFailure } from "../failure/engine-failure.tsx"
import { UsageLimit } from "../failure/usage-limit.tsx"

export function InterruptedNotice({
  model,
  taskId,
  tabId,
  chat,
}: { readonly model: AppModel; readonly taskId: string; readonly tabId: string; readonly chat: boolean }) {
  const row = useInterrupted(model, taskId, tabId)
  const { busy, resume, failure } = useResumeInterrupted(model)
  const exit = useTabFailure(model, taskId, tabId)
  const tab = useStore(model.tabs)[taskId]?.find((row) => row.id === tabId)
  const alive = tab?.engineAlive === true
  const opening = useEngineStarting(liveKey(taskId, tabId), tab)
  const narrow = useNarrow()
  const starting = !narrow && opening
  const [reviving, setReviving] = useState(false)
  const task = useRow(model, taskId)
  const status = task?.tabStatus?.[tabId]
  const limited = chat && !chatsAsBot(task) && status?.reason === "rate_limited" ? (status.since ?? 0) : null
  const [dismissed, setDismissed] = useState<number | null>(null)
  if (tab?.updating) return null
  if (!row) {
    if (!exit && limited !== null && limited !== dismissed)
      return (
        <output className={`m-1 ${INTERRUPTED_NOTICE}`} data-usage-limit>
          <UsageLimit model={model} taskId={taskId} tabId={tabId} onDismiss={() => setDismissed(limited)} />
        </output>
      )
    if (!chat || !exit || starting) return null
    const revive = () => {
      setReviving(true)
      model.client
        /* act-ok: 3 revive button has busy */
        .request("term.revive", { taskId, tabId, restartExited: true })
        .catch((err) => {
          if (!startFailureOf(err)) toast(err instanceof Error ? err.message : String(err), "error")
        })
        .then(() => model.refreshTabsNow(taskId))
        .finally(() => setReviving(false))
    }
    return (
      <div className={`m-1 ${INTERRUPTED_NOTICE}`}>
        <EngineFailure model={model} failure={exit} at={{ taskId, tabId }} busy={reviving} onRetry={revive} />
      </div>
    )
  }
  const resuming = busy || isResuming(row)
  const auto = !busy && isAuto(row)
  const why = alive
    ? undefined
    : (failure ?? (exit?.cause === "unknown" || exit?.cause === "stopped" ? undefined : exit))
  return (
    <Arrive fresh plain leave={() => true}>
      <output className={`m-1 ${INTERRUPTED_NOTICE}`}>
        <span className="min-w-0 flex-1">{interruptedText(row)}</span>
        {!why && (
          <Button variant="link" hit="tight" disabled={resuming} onClick={() => void resume([{ taskId, tabId }])}>
            {t(resuming ? "workspace.continuing" : auto ? "workspace.continueNow" : "workspace.continue")}
          </Button>
        )}
        {!resuming && (
          <Button variant="link" hit="tight" onClick={() => void updateEpisode(model, row, auto ? "hold" : "handle")}>
            {t(auto ? "workspace.notYet" : "workspace.dismiss")}
          </Button>
        )}
        {why && (
          <div className="basis-full">
            <EngineFailure
              model={model}
              failure={why}
              at={{ taskId, tabId }}
              busy={resuming}
              onRetry={() => void resume([{ taskId, tabId }])}
            />
          </div>
        )}
      </output>
    </Arrive>
  )
}
