import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { PANE_HINT, PANE_INSET } from "../ui/shell/pane.tsx"

export const isFolderGone = (err: unknown): boolean => err instanceof BridgeRequestError && err.code === "WORKTREE_GONE"

export function FilesUnread({
  error,
  onRetry,
  ...of
}: { model: AppModel; task: TaskRow; error: unknown; onRetry: () => void }) {
  if (!error) return null
  if (isFolderGone(error) && of.task.ownsBranch === true)
    return (
      <>
        <ErrorLine className={`${PANE_INSET} pt-1`}>{requestErrorText(error)}</ErrorLine>
        <FolderGone {...of} error={error} onBack={onRetry} />
      </>
    )
  return (
    <div className={PANE_INSET}>
      <SectionPending failed error={requestErrorText(error)} onRetry={onRetry} />
    </div>
  )
}

function FolderGone({
  model,
  task,
  error,
  onBack,
}: { model: AppModel; task: TaskRow; error: unknown; onBack: () => void }) {
  useLocale()
  const [step, setStep] = useState<"idle" | "asking" | "reading">("idle")
  const busy = step !== "idle"
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new error is the answer to the read.
  useEffect(() => setStep((now) => (now === "reading" ? "idle" : now)), [error])
  const remake = () => {
    setStep("asking")
    /* act-ok: 3 remake button has busy */
    model.client.request("task.ensureWorktree", { taskId: task.id }).then(
      () => {
        toast(t("files.remade"))
        setStep("reading")
        onBack()
      },
      (err) => {
        toast(requestErrorText(err), "error")
        setStep("idle")
      },
    )
  }
  return (
    <div data-folder-gone="">
      <p className={`${PANE_HINT} wrap-anywhere`}>{t("files.remakeHint", { branch: task.branch })}</p>
      <Button size="sm" className="mt-1 mb-2 ml-7 touch:min-h-11 narrow:min-h-11" busy={busy} onClick={remake}>
        {t(busy ? "files.remaking" : "files.remake")}
      </Button>
    </div>
  )
}
