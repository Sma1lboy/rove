import { useState } from "react"
import { ContinueChatDialog } from "./continue-chat-dialog.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { SettingsDialog } from "./settings-view.tsx"
import type { Notice } from "./term-contract.ts"
import { dialog, openNewSessionFor, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { termNotice } from "./ui/shell.ts"
import { LINK } from "./ui/text.ts"

export interface EngineExit {
  readonly code: number | null
  readonly since: number
}

export function noticeText(notice: Notice): string {
  switch (notice.kind) {
    case "restored":
      return t("workspace.restored")
    case "notLive":
      return t("workspace.tabNotLive")
    case "exited":
      return notice.code === null ? t("workspace.exitedNoCode") : t("workspace.exited", { code: notice.code })
    case "failed":
      return t("workspace.attachFailed", { message: notice.message })
    case "none":
      return ""
  }
}

export function engineExitText(code: number | null): string {
  return code === null ? t("workspace.engineExitedNoCode") : t("workspace.engineExited", { code })
}

export function TermNotice(props: {
  readonly notice: Notice
  readonly engineExit: EngineExit | null
  readonly model: AppModel
  readonly taskId: string
  readonly revive: { readonly busy: boolean; readonly error: string | null }
  readonly tabId?: string
  readonly onReopen?: (restartExited: boolean) => void
  readonly onRetryAttach?: () => void
  readonly usageLimit?: boolean
  readonly onDismissLimit?: () => void
}) {
  useLocale()
  const { notice, engineExit, model, taskId, tabId, revive } = props
  const lostEngine = notice.kind === "none" ? engineExit : null
  const limited = notice.kind === "none" && !lostEngine && props.usageLimit === true && !revive.error
  const [resuming, setResuming] = useState(false)
  if (notice.kind === "none" && !lostEngine && !limited) return null
  const resumeAt = limited
    ? model.tasks.get()?.attention.find((row) => row.taskId === taskId && row.state === "rate_limited")?.resumeAt
    : undefined

  const reopenable = notice.kind === "notLive" || notice.kind === "restored" || notice.kind === "exited"
  const gone = notice.kind === "exited" || lostEngine !== null
  const text = revive.error
    ? t("workspace.reopenFailed", { message: revive.error })
    : lostEngine
      ? engineExitText(lostEngine.code)
      : limited
        ? resumeAt
          ? t("workspace.usageLimitUntil", {
              time: new Date(resumeAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            })
          : t("workspace.usageLimit")
        : noticeText(notice)

  return (
    <div className={termNotice(notice.kind === "failed" || !!revive.error)}>
      <span>{text}</span>
      {props.onReopen && (reopenable || lostEngine) && (
        <button
          type="button"
          className={LINK}
          disabled={revive.busy}
          onClick={() => props.onReopen?.(lostEngine !== null)}
        >
          {revive.busy ? t("workspace.reopening") : lostEngine ? t("workspace.retry") : t("workspace.reopen")}
        </button>
      )}
      {notice.kind === "failed" && props.onRetryAttach && (
        <button type="button" className={LINK} onClick={props.onRetryAttach}>
          {t("workspace.retry")}
        </button>
      )}
      {limited && (
        <>
          <Button
            variant="link"
            hit="tight"
            onClick={() =>
              dialog.set(<ContinueChatDialog model={model} taskId={taskId} mode="continue" sourceTabId={tabId} />)
            }
          >
            {t("menu.continueEngine")}
          </Button>
          <Button
            variant="link"
            hit="tight"
            disabled={resuming}
            onClick={() => {
              setResuming(true)
              model.client
                .request("task.resumeQuota", { taskId })
                .catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
                .finally(() => setResuming(false))
            }}
          >
            {resuming ? t("workspace.resumingQuota") : t("workspace.resumeQuota")}
          </Button>
          <Button variant="link" hit="tight" onClick={props.onDismissLimit}>
            {t("workspace.dismiss")}
          </Button>
        </>
      )}
      {gone && (
        <>
          <button
            type="button"
            className={LINK}
            onClick={() => dialog.set(<SettingsDialog model={model} section="engines" />)}
          >
            {t("workspace.engineSettings")}
          </button>
          <button
            type="button"
            className={LINK}
            onClick={() => openNewSessionFor(model.tasks.get()?.tasks.find((row) => row.id === taskId))}
          >
            {t("menu.newChat")}
          </button>
          <Button
            variant="link"
            hit="tight"
            onClick={() =>
              dialog.set(<ContinueChatDialog model={model} taskId={taskId} mode="continue" sourceTabId={tabId} />)
            }
          >
            {t("menu.continueEngine")}
          </Button>
        </>
      )}
    </div>
  )
}
