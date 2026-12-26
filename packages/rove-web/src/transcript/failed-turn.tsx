import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { FORM_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { type ReactNode, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { pickBotModel, useBotRuntime } from "../bots/bot-model.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { EngineFailure, type StartFailure } from "../terminal/failure/engine-failure.tsx"
import { toast } from "../ui.ts"
import * as b from "../ui/chat/bot.ts"
import { ChatRow } from "../ui/chat/transcript-row.tsx"
import { CHAT_FAILED } from "../ui/chat/transcript.ts"
import { Select } from "../ui/controls/select.tsx"
import { failedTurn, modelFailure } from "./failed-turn.ts"
import { deliver } from "./outbox.tsx"
import type { Entry } from "./transcript-data.ts"

const noModelLine = (model: string): string =>
  model ? t("transcript.noModel", { model }) : t("transcript.noModelUnnamed")

export function failedLine(entry: Entry): ReactNode {
  const lost = entry.role === "system" && entry.tools.length === 0 ? modelFailure(entry.text) : null
  return lost ? (
    <ChatRow
      as="p"
      lead="failed"
      className={CHAT_FAILED}
      title={entry.text}
      data-index={entry.index}
      data-tp-part="failed"
    >
      {noModelLine(lost.model)}
    </ChatRow>
  ) : null
}

export function FailedTurn(props: {
  model: AppModel
  task: TaskRow
  tabId: string
  error: string
  failure?: StartFailure | null
  shown: boolean
  entries: readonly Entry[]
}) {
  const { model, task, tabId } = props
  const runtime = useBotRuntime(model, task, tabId)
  const [now, setNow] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const turn = failedTurn(props.error, props.entries)
  const lost = modelFailure(props.error)
  const told = props.shown && lost !== null
  const picks = runtime.modelOptions.map((option) => ({ value: option.id, label: option.label }))
  const again = () => {
    setSending(true)
    deliver(model, task.id, tabId, turn.sent, false).catch(() => setSending(false))
  }
  if (props.failure)
    return (
      <div className={b.BOT_FAILED_UNDER} data-tp-part="failed-turn">
        <EngineFailure
          model={model}
          failure={props.failure}
          at={{ taskId: task.id, tabId }}
          busy={sending}
          {...(turn.sent ? { onRetry: again } : {})}
        />
      </div>
    )
  const body = (
    <div className={b.BOT_FAILED_BODY}>
      {!told && (
        <p className={b.BOT_FAILED_HEAD}>
          {lost
            ? noModelLine(lost.model)
            : props.shown
              ? t("transcript.turnFailed")
              : t("transcript.turnFailedSaid", { error: props.error })}
        </p>
      )}
      {turn.ran > 0 && <p className={b.BOT_FAILED_LINE}>{t("transcript.turnFailedRan", { n: turn.ran })}</p>}
      <p className={b.BOT_FAILED_LINE}>
        {now
          ? t("transcript.turnModelNow", { model: now })
          : t(lost ? "transcript.turnFailedPick" : "transcript.turnFailedNext")}
      </p>
      <div className={b.BOT_FAILED_ACTS}>
        {chatsAsBot(task) && picks.length > 0 && (
          <Select
            label={t("chatbar.model")}
            value={runtime.selectedModelId}
            picks={picks}
            onPick={(id) =>
              pickBotModel(model, { taskId: task.id, tabId }, runtime, id).then(
                () => setNow(picks.find((pick) => pick.value === id)?.label ?? id),
                (e) => toast(e instanceof Error ? e.message : String(e), "error"),
              )
            }
          />
        )}
        {turn.sent !== "" && (
          <Button className={FORM_HEIGHT} disabled={sending} onClick={again}>
            {t("transcript.turnSendAgain")}
          </Button>
        )}
      </div>
    </div>
  )
  return told ? (
    <div className={b.BOT_FAILED_UNDER} data-tp-part="failed-turn">
      {body}
    </div>
  ) : (
    <ChatRow as="div" lead="failed" className={b.BOT_FAILED} data-tp-part="failed-turn">
      {body}
    </ChatRow>
  )
}
