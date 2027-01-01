import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { useSelector, useStore } from "../../store.ts"
import { whenPainted } from "../../terminal/term-painted.ts"
import { useOpeningLine } from "../../transcript/live/opening-line.ts"
import { TurnStatus } from "../../transcript/live/turn-status.tsx"
import { OpeningWords } from "../../transcript/outbox.tsx"
import * as s from "../../ui/chat/transcript.ts"
import { PANE_COVER } from "../../ui/shell/shell.ts"
import { awaitsTerminal, openingWords, startedAt } from "../opening-session.ts"
import { starts } from "./starting.ts"

const OPENING_MAX_MS = 10_000

export function useOpening(model: AppModel, task: TaskRow | null): boolean {
  const [over, end] = useState<string | null>(null)
  const launching = useStore(model.opening).has(task?.id ?? "")
  const ended = useSelector(
    model.tabs,
    (all) => all[task?.id ?? ""]?.some((tab) => tab.exit && !tab.engineAlive) === true,
  )
  const due = !!task && !ended && !task.archived && task.connector !== "inbox" && (launching || awaitsTerminal(task.id))
  const id = due ? task.id : null
  useEffect(() => {
    if (!id) return
    const timer = launching ? undefined : setTimeout(() => end(id), OPENING_MAX_MS)
    const off = whenPainted(id, () => end(id))
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [id, launching])
  return id !== null && over !== id
}

export function OpeningChat({ model, task, underTabs }: { model: AppModel; task: TaskRow; underTabs?: boolean }) {
  const words = useSelector(openingWords, (all) => all[task.id])
  const failed = useSelector(starts, (all) => all[task.id]?.error !== undefined)
  const line = useOpeningLine(model, task) ?? { text: t("workspace.opening"), since: startedAt(task.id) }
  return (
    <div className={PANE_COVER}>
      <div className={s.CHAT} data-tp-part="transcript">
        <div className={underTabs ? s.CHAT_THREAD : s.CHAT_THREAD_WIDE}>
          <div className={s.CHAT_THREAD_ROWS}>
            {words !== undefined && <OpeningWords model={model} taskId={task.id} text={words} />}
          </div>
        </div>
        {!failed && (
          <div className={s.CHAT_FLOAT}>
            <div className={s.CHAT_FLOAT_STATUS}>
              <TurnStatus live={`opening ${task.id}`} since={line.since} running={line.text} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
