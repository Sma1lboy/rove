import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { useInterrupted } from "../inbox/interrupted.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { openSettings } from "../shell/open-actions.ts"
import { useSelector } from "../store.ts"
import { openNewSessionFor, openNewSessionFrom, toast } from "../ui.ts"
import { termNotice } from "../ui/shell/shell.ts"
import { EngineFailure, type StartFailure, useTabFailure } from "./failure/engine-failure.tsx"
import { KeysHeld } from "./input/keys-held.tsx"
import { type Notice, streamKey } from "./term-contract.ts"

export interface EngineExit {
  readonly code: number | null
  readonly since: number
  readonly failure?: StartFailure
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
  readonly leafId?: string
  readonly onReopen?: (restartExited: boolean) => void
  readonly onRetryAttach?: () => void
  readonly usageLimit?: boolean
  readonly onDismissLimit?: () => void
  readonly composer?: boolean
}) {
  useLocale()
  const { notice, engineExit, model, taskId, tabId, revive } = props
  const handoff = () =>
    openNewSessionFrom({ handoff: { taskId, tabId: tabId ?? model.selection.get().tabId ?? "tab-1" } })
  const lostEngine = notice.kind === "none" ? engineExit : null
  const limited = notice.kind === "none" && !lostEngine && props.usageLimit === true && !revive.error
  const [resuming, setResuming] = useState(false)
  const interrupted = useInterrupted(model, taskId, tabId ?? null)
  const exit = useTabFailure(model, taskId, tabId ?? null)
  const tab = useSelector(model.tabs, (all) => all[taskId]?.find((row) => row.id === tabId))
  const updating = tab?.updating && (!props.leafId || props.leafId === "leaf-1")
  const reconnect = useRef(false)
  useEffect(() => {
    if (updating) {
      reconnect.current = true
      return
    }
    if (!reconnect.current) return
    reconnect.current = false
    if (tab?.alive && (notice.kind === "exited" || notice.kind === "notLive")) props.onRetryAttach?.()
  }, [updating, tab?.alive, notice.kind, props.onRetryAttach])
  if (updating) return <output className={termNotice(false)}>{t("bots.updating")}</output>
  if (notice.kind === "none" && !lostEngine && !limited)
    return tabId ? <KeysHeld stream={streamKey(taskId, tabId, props.leafId)} /> : null
  if (props.composer && interrupted && notice.kind !== "failed" && !revive.error) return null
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
              time: clock(resumeAt),
            })
          : t("workspace.usageLimit")
        : noticeText(notice)

  const failure = lostEngine?.failure ?? (reopenable && !revive.error && exit?.cause === "stopped" ? exit : undefined)
  if (failure)
    return (
      <div className={termNotice(false)}>
        <EngineFailure
          model={model}
          failure={failure}
          at={{ taskId, tabId: tabId ?? model.selection.get().tabId ?? "tab-1" }}
          busy={revive.busy}
          onRetry={props.onReopen && (() => props.onReopen?.(lostEngine !== null))}
        />
      </div>
    )

  return (
    <div className={termNotice(notice.kind === "failed" || !!revive.error)}>
      <span>{text}</span>
      {props.onReopen && (reopenable || lostEngine) && (
        <Button variant="link" hit="tight" disabled={revive.busy} onClick={() => props.onReopen?.(lostEngine !== null)}>
          {revive.busy ? t("workspace.reopening") : lostEngine ? t("workspace.retry") : t("workspace.reopen")}
        </Button>
      )}
      {notice.kind === "failed" && props.onRetryAttach && (
        <Button variant="link" hit="tight" onClick={props.onRetryAttach}>
          {t("workspace.retry")}
        </Button>
      )}
      {limited && (
        <>
          <Button variant="link" hit="tight" onClick={handoff}>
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
          <Button variant="link" hit="tight" onClick={() => openSettings(model, "engines")}>
            {t("workspace.engineSettings")}
          </Button>
          <Button
            variant="link"
            hit="tight"
            onClick={() => openNewSessionFor(model.tasks.get()?.tasks.find((row) => row.id === taskId))}
          >
            {t("menu.newTask")}
          </Button>
          <Button variant="link" hit="tight" onClick={handoff}>
            {t("menu.continueEngine")}
          </Button>
        </>
      )}
    </div>
  )
}
