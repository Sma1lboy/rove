import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { ACTIONS, DIALOG_BODY, INPUT, LINK } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { DocSharePreview, DocSharedPage, TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { dayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { closeDialog, dialog } from "../ui.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { DOC_PAGE_FRAME } from "../ui/controls/editor.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT } from "../ui/controls/text.ts"
import { docErrorText } from "./doc-source.ts"

const SETUP = "https://github.com/Sma1lboy/rove/blob/main/docs/SHARING.md#setting-up-the-page-server"

function ShareDialog({ model, task, name }: { model: AppModel; task: TaskRow; name: string }) {
  const read = useRemembered<DocSharePreview>(model, "doc.sharePreview", { taskId: task.id, name })
  const [made, setMade] = useState<{ readonly page: DocSharedPage; readonly rev: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shown = read.value
  const page = made?.page ?? shown?.page ?? null
  const publish = async (rev: string) => {
    setBusy(true)
    setError(null)
    try {
      /* act-ok: 3 share button has busy */
      const done = await model.client.request<{ page: DocSharedPage }>("doc.share", { taskId: task.id, name, rev })
      setMade({ page: done.page, rev })
    } catch (err) {
      setError(docErrorText(err))
      read.reload()
    } finally {
      setBusy(false)
    }
  }
  if (!shown)
    return (
      <DialogShell title={t("docs.shareTitle", { name })} wide keeps>
        <SectionPending failed={read.failed} error={read.error} rows={6} onRetry={() => read.reload()} />
      </DialogShell>
    )
  if (shown.server === null)
    return (
      <DialogShell title={t("docs.shareTitle", { name })} keeps>
        <div className={DIALOG_BODY} data-share-setup="">
          <p>{t("docs.shareNoServer")}</p>
          <p className="text-muted-foreground">{codeText(t("docs.shareSetup"))}</p>
          <a className={LINK} href={SETUP} target="_blank" rel="noreferrer">
            {t("docs.shareSetupLink")}
          </a>
          <div className={ACTIONS}>
            <Button onClick={() => read.reload()}>{t("docs.shareCheckAgain")}</Button>
          </div>
        </div>
      </DialogShell>
    )
  const current = made?.rev === shown.rev
  return (
    <DialogShell title={t("docs.shareTitle", { name })} wide keeps>
      <div className={DIALOG_BODY}>
        <p className={HINT}>{t("docs.shareLead", { server: new URL(shown.server).host })}</p>
        <p className={HINT}>{t(page ? "docs.shareNamed" : "docs.shareNamedFirst", { title: shown.title })}</p>
        {shown.missing.length > 0 && (
          <p className={HINT} title={shown.missing.join("\n")}>
            {t("docs.shareMissing", { count: shown.missing.length })}
          </p>
        )}
        {/<img [^>]*src="https?:/i.test(shown.html) && <p className={HINT}>{t("docs.shareRemote")}</p>}
        <iframe
          title={t("docs.sharePreview")}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={shown.html}
          className={`${DOC_PAGE_FRAME} ${staleClass(read.stale)}`}
        />
        {page && (
          <>
            <input
              className={INPUT}
              readOnly
              aria-label={t("docs.shareLink")}
              value={page.url}
              onFocus={(e) => e.currentTarget.select()}
            />
            <p className={HINT}>{t("docs.shareRound", { round: page.round, time: dayClock(page.publishedAt) })}</p>
            <p className={HINT}>{t("docs.shareLapses")}</p>
          </>
        )}
        <ErrorLine>{error}</ErrorLine>
        <div className={ACTIONS}>
          {page && (
            <CopyButton tone={current ? "primary" : "neutral"} label={t("docs.shareCopy")} text={page.url}>
              {t("docs.shareCopy")}
            </CopyButton>
          )}
          {current ? (
            <Button onClick={closeDialog}>{t("docs.shareDone")}</Button>
          ) : (
            <Button
              tone="primary"
              busy={busy}
              disabled={read.stale || read.failed}
              onClick={() => void publish(shown.rev)}
            >
              {t(page ? "docs.shareUpdate" : "docs.sharePublish")}
            </Button>
          )}
        </div>
      </div>
    </DialogShell>
  )
}

export function shareDoc(model: AppModel, task: TaskRow, name: string): void {
  dialog.set(<ShareDialog model={model} task={task} name={name} />)
}
