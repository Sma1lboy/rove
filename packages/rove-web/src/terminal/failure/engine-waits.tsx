import type { TaskRow } from "rove-bridge/protocol"
import { showEngineTerminal } from "../../blocks/block-terminal.ts"
import type { AppModel } from "../../model.ts"
import * as s from "../../ui/chat/transcript.ts"
import { EngineFailure } from "./engine-failure.tsx"

export function EngineWaits(props: { model: AppModel; task: TaskRow; tabId: string; waits: "signIn" | "setup" }) {
  const { model, task, tabId, waits } = props
  return (
    <div className={s.chatNoticeClass({ flash: false })} data-tp-part="engine-waits">
      <EngineFailure
        model={model}
        failure={{ cause: waits, engine: task.engine?.name ?? "" }}
        at={{ taskId: task.id, tabId }}
        onFix={() => showEngineTerminal(task.id, tabId)}
      />
    </div>
  )
}
