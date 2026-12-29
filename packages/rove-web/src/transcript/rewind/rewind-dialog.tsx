import { ChatFoldRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useCallback, useEffect, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { composerFor, draftKey } from "../../terminal/composer/term-drafts.ts"
import { closeDialog, dialog, toast } from "../../ui.ts"
import { Chip } from "../../ui/controls/chip.tsx"
import { DialogActions, DialogShell } from "../../ui/controls/dialogs.tsx"
import { SectionPending } from "../../ui/controls/stale.tsx"
import { quoteOf } from "../attachments.tsx"
import type { Entry } from "../transcript-data.ts"
import {
  type RewindFile,
  type RewindPart,
  type RewindPreview,
  type RewindReply,
  asideMs,
  choicesOf,
  codeOf,
  largeNames,
  rewindError,
  sortFiles,
  whyNot,
  withAside,
} from "./rewind-data.ts"
import { backInComposer } from "./set-aside.ts"

function Files({ files }: { files: readonly RewindFile[] }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0 font-mono text-meta">
      {files.map((file) => (
        <li key={file.path} className="flex min-h-6 min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate [direction:rtl]" title={file.path}>
            <bdi>{file.path}</bdi>
          </span>
          {file.change !== "modified" && (
            <span className="flex-none font-sans text-subtle-foreground">
              {t(file.change === "added" ? "rewind.wasAdded" : "rewind.wasDeleted")}
            </span>
          )}
          {file.added ? <Chip tone="added">+{file.added}</Chip> : null}
          {file.removed ? <Chip tone="removed">−{file.removed}</Chip> : null}
        </li>
      ))}
    </ul>
  )
}

function FilePlan(props: {
  files: Extract<RewindPreview["files"], { available: true }>
  hand: boolean
  onHand: () => void
}) {
  const { mine, mixed, hand, missing, kept } = sortFiles(props.files.list)
  const { old, large, repos = [], cut, aside = [] } = props.files
  return (
    <div className="flex flex-col gap-3" data-tp-part="rewind-files">
      {mine.length > 0 && (
        <section>
          <p className="text-muted-foreground">{t("rewind.goBack", { count: mine.length })}</p>
          <Files files={mine} />
          <p className="text-subtle-foreground">{t("rewind.whileWorking")}</p>
        </section>
      )}
      {mixed.length > 0 && (
        <section data-tp-part="rewind-mixed">
          <p className="text-warning">{t("rewind.mixed", { count: mixed.length })}</p>
          <Files files={mixed} />
        </section>
      )}
      {hand.length > 0 && (
        <section data-tp-part="rewind-hand">
          <CheckRow
            icon={null}
            name={t("rewind.hand", { count: hand.length })}
            subtitle={t("rewind.handKept")}
            checked={props.hand}
            onToggle={props.onHand}
          />
          <Files files={hand} />
        </section>
      )}
      {props.files.list.some((file) => file.staged) && (
        <p className="text-warning" data-tp-part="rewind-staged">
          {t("rewind.staged")}
        </p>
      )}
      {old && (
        <p className="text-warning" data-tp-part="rewind-old">
          {t("rewind.old")}
        </p>
      )}
      {missing.length > 0 && (
        <section data-tp-part="rewind-missing">
          <p className="text-muted-foreground">{t("rewind.missing", { count: missing.length })}</p>
          <Files files={missing} />
        </section>
      )}
      {kept.length > 0 && (
        <ChatFoldRow summary={t("rewind.kept", { count: kept.length })} data-tp-part="rewind-kept">
          <Files files={kept} />
        </ChatFoldRow>
      )}
      {large && (
        <p className="text-muted-foreground wrap-anywhere" data-tp-part="rewind-large">
          {t("rewind.large", { names: largeNames(large) })}
        </p>
      )}
      {repos.length > 0 && (
        <p className="text-muted-foreground wrap-anywhere" data-tp-part="rewind-repos">
          {t("rewind.repos", { names: repos.join(", ") })}
        </p>
      )}
      {cut !== undefined && (
        <p className="text-warning" data-tp-part="rewind-cut">
          {t("rewind.cut", { n: cut })}
        </p>
      )}
      {aside.length > 0 && (
        <section data-tp-part="rewind-aside">
          <p className="text-muted-foreground">{t("rewind.aside", { count: aside.length })}</p>
          <p className="whitespace-pre-wrap font-mono text-meta wrap-anywhere">{aside.join("\n")}</p>
        </section>
      )}
      {props.files.commits > 0 && (
        <p className="text-muted-foreground">
          {props.files.pushed > 0
            ? t("rewind.commitsPushed", { count: props.files.commits, pushed: props.files.pushed })
            : t("rewind.commits", { count: props.files.commits })}
        </p>
      )}
    </div>
  )
}

export function RewindDialog(props: {
  model: AppModel
  taskId: string
  tabId: string
  entry: Entry
  onDone: () => void
}) {
  useLocale()
  const { model, taskId, tabId, entry } = props
  const message = entry.ref ?? ""
  const [preview, setPreview] = useState<RewindPreview | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [picked, setPicked] = useState<RewindPart>("both")
  const [hand, setHand] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setFailed(null)
    setPreview(null)
    try {
      setPreview(await model.client.request<RewindPreview>("chat.rewindPreview", { taskId, tabId, message }))
    } catch (err) {
      setFailed(rewindError(err))
    }
  }, [model, taskId, tabId, message])
  useEffect(() => void load(), [load])

  const choices = preview ? choicesOf(preview) : []
  const part = choices.includes(picked) ? picked : choices[0]
  const files = preview?.files.available && part !== "conversation" ? preview.files : null
  const idle = !files?.list.some((file) => file.reverts || (hand && file.owner === "hand")) && part !== "conversation"
  const nothingPicked = part === undefined || (part === "files" && idle)

  const go = async () => {
    const here = dialog.get()
    setBusy(true)
    setError(null)
    try {
      /* act-ok: 3 rewind dialog has busy */
      const reply = await model.client.request<RewindReply>("chat.rewind", {
        taskId,
        tabId,
        message,
        ...(part === "both" ? {} : { only: part }),
        ...(files ? { expect: files.token, ...(hand ? { includeHand: true } : {}) } : {}),
      })
      backInComposer(model, taskId, tabId, reply.queued, part === "files" ? undefined : entry)
      if (dialog.get() === here) closeDialog()
      toast(withAside(t("rewind.done"), reply), "info", undefined, asideMs(reply))
      props.onDone()
      requestAnimationFrame(() => composerFor(draftKey(taskId, tabId))?.querySelector("textarea")?.focus())
    } catch (err) {
      if (dialog.get() !== here) return toast(rewindError(err), "error")
      setError(rewindError(err))
      if (codeOf(err) === "PLAN_CHANGED") void load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogShell title={t("rewind.title")} keeps wide>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (!nothingPicked && !busy) void go()
        }}
      >
        <p className="line-clamp-2 border-border-strong border-l-2 pl-2 text-muted-foreground wrap-anywhere">
          {quoteOf(entry)}
        </p>
        {!preview ? (
          <SectionPending failed={failed !== null} error={failed ?? ""} rows={4} onRetry={() => void load()} />
        ) : (
          <div className="flex flex-col gap-3 motion-safe:animate-fade-in" data-tp-part="rewind-preview">
            {choices.length > 1 && (
              <Segmented
                label={t("rewind.what")}
                value={part ?? "both"}
                picks={choices.map((value) => ({ value, label: t(`rewind.${value}`) }))}
                onPick={setPicked}
              />
            )}
            {part !== undefined && part !== "files" && <p data-tp-part="rewind-to-box">{t("rewind.toBox")}</p>}
            {!preview.conversation.available && <p>{whyNot(preview.conversation.reason)}</p>}
            {!preview.files.available && <p>{whyNot(preview.files.reason)}</p>}
            {preview.files.available && !choices.includes("files") && <p>{t("rewind.noFiles")}</p>}
            {files && <FilePlan files={files} hand={hand} onHand={() => setHand(!hand)} />}
            {preview.running && <p>{t("rewind.stops")}</p>}
            {preview.commands && (preview.running || part !== "files") && <p>{t("rewind.stopsCommands")}</p>}
            <p className="text-subtle-foreground">{t("rewind.outside")}</p>
          </div>
        )}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy} disabled={nothingPicked} submitLabel={t(busy ? "rewind.going" : "rewind.act")} />
      </form>
    </DialogShell>
  )
}
