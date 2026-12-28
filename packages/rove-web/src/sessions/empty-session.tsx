import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { liveKey } from "../transcript/headless-live.ts"
import { outbox } from "../transcript/outbox-store.ts"
import { RefText } from "../transcript/refs/ref-text.tsx"
import { openNewSessionFor, toast } from "../ui.ts"
import { PLACEHOLDER_BOX } from "../ui/shell/shell.ts"
import { removeLeft } from "../unsent/left-notice.tsx"
import { openTab } from "./task-dialogs.tsx"

export function EmptySession({ model, task }: { model: AppModel; task: TaskRow }) {
  const left = (useStore(outbox)[liveKey(task.id, "tab-1")] ?? []).filter((item) => item.failed !== undefined)
  const checking = left.some((item) => item.sending)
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
        <blockquote className="m-0 line-clamp-6 max-w-[60ch] wrap-anywhere whitespace-pre-wrap text-foreground">
          <RefText model={model} text={prompt} />
        </blockquote>
      )}
      <Button tone="primary" disabled={checking} onClick={() => void start()}>
        {task.engine ? t("workspace.startEngine", { engine: task.engine.name }) : t("workspace.startSession")}
      </Button>{" "}
      <Button tone="primary" onClick={() => openNewSessionFor(task)}>
        {t("menu.newTask")}
      </Button>
    </div>
  )
}
