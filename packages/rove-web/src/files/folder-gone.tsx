import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { PANE_INSET } from "../ui/shell/pane.tsx"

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
        <ErrorLine className={PANE_INSET}>{requestErrorText(error)}</ErrorLine>
        <FolderGone {...of} onBack={onRetry} />
      </>
    )
  return (
    <div className={PANE_INSET}>
      <SectionPending failed error={requestErrorText(error)} onRetry={onRetry} />
    </div>
  )
}

function FolderGone({ model, task, onBack }: { model: AppModel; task: TaskRow; onBack: () => void }) {
  useLocale()
  const [busy, setBusy] = useState(false)
  const remake = () => {
    setBusy(true)
    model.client
      .request("task.ensureWorktree", { taskId: task.id })
      .then(
        () => {
          toast(t("files.remade"))
          onBack()
        },
        (err) => toast(requestErrorText(err), "error"),
      )
      .finally(() => setBusy(false))
  }
  return (
    <div className={`${PANE_INSET} flex flex-col items-start gap-2 pt-1 pb-2`} data-folder-gone="">
      <p className="m-0 max-w-full text-muted-foreground wrap-anywhere">
        {t("files.remakeHint", { branch: task.branch })}
      </p>
      <Button size="sm" className="touch:min-h-11 narrow:min-h-11" disabled={busy} onClick={remake}>
        {t(busy ? "files.remaking" : "files.remake")}
      </Button>
    </div>
  )
}
