import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { openTab } from "../sessions/task-dialogs.tsx"
import { useStore } from "../store.ts"
import { liveKey } from "../transcript/headless-live.ts"
import { outbox } from "../transcript/outbox-store.ts"
import { RefText } from "../transcript/refs/ref-text.tsx"
import { openNewSessionFor, toast } from "../ui.ts"
import { PLACEHOLDER_BOX, UNSENT_WORDS } from "../ui/shell/shell.ts"
import { removeLeft } from "./left-notice.tsx"

export function EmptySession({ model, task }: { model: AppModel; task: TaskRow }) {
  const left = (useStore(outbox)[liveKey(task.id, "tab-1")] ?? []).filter((item) => item.failed !== undefined)
  const checking = left.some((item) => item.sending)
  const provision = useStore(model.provisioning)[task.id]
  const prompt = left.map((item) => item.text).join("\n\n")
  const start = async () => {
    try {
      await openTab(model, task.id, { kind: "engine", ...(prompt ? { prompt } : {}) })
      for (const item of left) removeLeft(model, task.id, "tab-1", item)
    } catch (e) {
      toast(requestErrorText(e), "error")
    }
  }
  return (
    <div className={PLACEHOLDER_BOX}>
      <p>{t(prompt ? "workspace.notSentYet" : "workspace.noTabs")}</p>
      {prompt && (
        <blockquote className={UNSENT_WORDS}>
          <RefText model={model} text={prompt} />
        </blockquote>
      )}
      <ErrorLine>{provision?.error}</ErrorLine>
      <Button tone="primary" busy={provision?.error === null} disabled={checking} onClick={() => void start()}>
        {task.engine ? t("workspace.startEngine", { engine: task.engine.name }) : t("workspace.startSession")}
      </Button>{" "}
      <Button onClick={() => openNewSessionFor(task)}>{t("menu.newTask")}</Button>
    </div>
  )
}
