import type { TaskRow } from "rove-bridge/protocol"
import { showEngineTerminal } from "../../blocks/block-terminal.ts"
import type { AppModel } from "../../model.ts"
import { answerInTerminal } from "../../panels/panel-layout.ts"
import { isNarrow } from "../../shell/layout.ts"
import { leadToTerminal } from "../../transcript/live/asks-terminal.ts"
import * as s from "../../ui/chat/transcript.ts"
import { EngineFailure } from "./engine-failure.tsx"

export function EngineWaits(props: {
  model: AppModel
  task: TaskRow
  tabId: string
  waits: "signIn" | "setup" | "trust"
}) {
  const { model, task, tabId, waits } = props
  const answer = () => {
    if (!isNarrow()) return showEngineTerminal(task.id, tabId)
    leadToTerminal(task.id)
    answerInTerminal(task.id)
  }
  return (
    <div className={s.chatNoticeClass({ flash: false })} data-tp-part="engine-waits">
      <EngineFailure
        model={model}
        failure={{ cause: waits, engine: task.engine?.name ?? "" }}
        at={{ taskId: task.id, tabId }}
        onFix={answer}
      />
    </div>
  )
}
