import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"
import type { DocChanges, DocVersion, DocVersions, ListedHistory, RestoredText, TaskRow } from "rove-bridge/protocol"
import { type TextDoc, withKept } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import { useRow } from "../lib/every-row.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { toast } from "../ui.ts"
import { DOC_CHANGE, DOC_VERSIONS, DOC_VERSION_ACTIONS } from "../ui/controls/editor.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { copy } from "../ui/copy-text.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { CK_AGE } from "../ui/review/checks.ts"
import { PANE_INSET, PaneHead, PaneLine } from "../ui/shell/pane.tsx"
import { SIDE_EMPTY } from "../ui/shell/panel.ts"
import { docErrorText } from "./doc-source.ts"
import { PatchLines } from "./patch-lines.tsx"

const POLL_MS = 5000

export function authorName(by: DocVersion["by"]): string {
  if (by.kind === "person") return t("docs.byYou")
  return by.kind === "session" ? by.title : t("docs.byUnknown")
}

export function versionNote(version: DocVersion): string {
  const { action, name, source } = version
  if (action === "imported") return t("docs.imported", { path: source?.path ?? "" })
  if (action === "renamed") return t("docs.renamed", { name })
  return t(`docs.action.${action}`)
}

async function putBack(
  model: AppModel,
  taskId: string,
  doc: TextDoc,
  version: number,
): Promise<{ readonly undo: number | null; readonly trash?: string } | null> {
  await doc.save()
  const { conflict, disk } = doc.state.get()
  if (conflict) {
    toast(t("docs.settleFirst"), "error")
    return null
  }
  /* act-ok: 3 restore button has busy */
  const wrote = await model.client.request<RestoredText>("doc.restoreVersion", {
    taskId,
    name: doc.source.name,
    version,
    ...(disk ? { base: disk.rev } : {}),
  })
  await doc.refresh()
  if ("conflict" in wrote) {
    toast(withKept(t("docs.changedMeanwhile"), wrote.kept), "error")
    return null
  }
  return { undo: wrote.replaced, trash: wrote.trash }
}

function Changes({
  model,
  taskId,
  name,
  version,
  from,
}: { model: AppModel; taskId: string; name: string; version: DocVersion; from: number | null }) {
  const asked = { taskId, name, from, to: version.id }
  const read = useRemembered<DocChanges>(model, "doc.changes", asked, {
    freshMs: Number.POSITIVE_INFINITY,
  })
  if (read.code === "DOC_VERSION_GONE") return <p className={PLACEHOLDER_LINE}>{t("docs.versionGone")}</p>
  if (!read.value)
    return (
      <SectionPending failed={read.failed} error={read.error} rows={3} className="px-3" onRetry={() => read.reload()} />
    )
  const { patch } = read.value
  if (patch === null) return <p className={PLACEHOLDER_LINE}>{t("editor.tooDifferent")}</p>
  return <PatchLines patch={patch} name={name} />
}

function Version(props: {
  model: AppModel
  task: TaskRow
  name: string
  version: DocVersion
  from: number | null
  latest: boolean
  now: number
  onRestore: () => Promise<void>
}) {
  const { model, task, name, version, from, latest, now } = props
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { by } = version
  const author = useRow(model, by.kind === "session" ? by.taskId : null)
  const restorable = !latest && version.rev !== null && !version.unsaved
  return (
    <li className={DOC_CHANGE} data-version={version.id}>
      <Button
        variant="row"
        className={rowClass({ size: "file-narrow" })}
        aria-expanded={open}
        title={new Date(version.at).toLocaleString()}
        onClick={() => {
          setSeen(true)
          setOpen(!open)
        }}
      >
        <Chevron right={!open} />
        <span className={`${ROW_TITLE} flex gap-1.5`}>
          <span className="min-w-6 truncate">{authorName(by)}</span>
          <span className="max-w-[70%] flex-none truncate text-subtle-foreground">{versionNote(version)}</span>
        </span>
        <span className={`${CK_AGE} pl-2`}>
          {latest && `${t("docs.current")} · `}
          {compactAge(now - Date.parse(version.at))}
        </span>
      </Button>
      <Fold open={open}>
        {(restorable || (author && author.id !== task.id)) && (
          <div className={DOC_VERSION_ACTIONS}>
            {restorable && (
              <Button
                size="sm"
                busy={busy}
                onClick={() => {
                  setBusy(true)
                  void props.onRestore().finally(() => setBusy(false))
                }}
              >
                {t("docs.restore")}
              </Button>
            )}
            {author && author.id !== task.id && (
              <Button size="sm" onClick={() => model.select(author.id)}>
                {t("docs.openSession")}
              </Button>
            )}
          </div>
        )}
        {seen &&
          (version.unsaved ? (
            <p className={PLACEHOLDER_LINE}>{t("docs.notKept")}</p>
          ) : (
            <Changes model={model} taskId={task.id} name={name} version={version} from={from} />
          ))}
      </Fold>
    </li>
  )
}

export function DocHistory({
  model,
  task,
  doc,
  shown,
}: { model: AppModel; task: TaskRow; doc: TextDoc; shown: boolean }) {
  useLocale()
  const { name } = doc.source
  const asked = { taskId: task.id, name }
  const list = useRemembered<{ doc: DocVersions }>(model, "doc.history", asked, {
    poll: shown ? POLL_MS : undefined,
  })
  const versions = list.value?.doc.versions
  const failed = (err: unknown) => toast(docErrorText(err), "error")
  const restore = async (version: number, undoing = false): Promise<void> => {
    try {
      const done = await putBack(model, task.id, doc, version)
      list.reload()
      if (!done) return
      const { undo, trash } = done
      if (trash) {
        toast(t("docs.restoredTrash"), "info", { label: t("docs.copyPath"), run: () => void copy(trash, name) })
        return
      }
      toast(
        t(undoing ? "docs.undone" : "docs.restored"),
        "info",
        undoing || !undo ? undefined : { label: t("docs.undo"), run: () => void restore(undo, true) },
      )
    } catch (err) {
      failed(err)
    }
  }
  if (!versions)
    return (
      <SectionPending failed={list.failed} error={list.error} rows={6} className="px-3" onRetry={() => list.reload()} />
    )
  const now = Date.now()
  return (
    <ol
      className={`${DOC_VERSIONS} ${staleClass(list.stale)}`}
      aria-label={t("docs.history")}
      aria-busy={list.stale || undefined}
      data-doc-history=""
    >
      {versions.map((version, i) => (
        <Version
          key={version.id}
          model={model}
          task={task}
          name={name}
          version={version}
          from={versions.slice(i + 1).find((older) => !older.unsaved)?.id ?? null}
          latest={i === 0}
          now={now}
          onRestore={() => restore(version.id)}
        />
      ))}
    </ol>
  )
}

function useDeletedDocs(model: AppModel, task: TaskRow, onRestored: (name: string) => void) {
  const [error, setError] = useState<string | null>(null)
  const list = useRemembered<{ docs: readonly ListedHistory[] }>(
    model,
    "doc.history",
    { taskId: task.id },
    { poll: POLL_MS },
  )
  const gone = (list.value?.docs ?? []).filter((doc) => doc.deleted && doc.text !== null)
  const [busy, setBusy] = useState<string | null>(null)
  const restore = async ({ name, text }: ListedHistory) => {
    setError(null)
    setBusy(name)
    try {
      /* act-ok: 3 restore button has busy */
      await model.client.request("doc.restoreVersion", { taskId: task.id, name, version: text })
      list.reload()
      onRestored(name)
    } catch (err) {
      setError(docErrorText(err))
    } finally {
      setBusy(null)
    }
  }
  return { gone, restore, error, busy }
}

export function GoneDoc(props: { model: AppModel; task: TaskRow; name: string; onRestored: () => void }) {
  const { gone, restore, error, busy } = useDeletedDocs(props.model, props.task, props.onRestored)
  const doc = gone.find(({ name }) => name === props.name)
  return (
    <div className={SIDE_EMPTY} data-gone-doc="">
      <p className="m-0">{t("docs.gone")}</p>
      {doc && (
        <Button size="sm" busy={busy === doc.name} onClick={() => void restore(doc)}>
          {t("docs.restoreDeleted")}
        </Button>
      )}
      <ErrorLine>{error}</ErrorLine>
    </div>
  )
}

export function DeletedDocs({
  model,
  task,
  onRestored,
}: { model: AppModel; task: TaskRow; onRestored: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const { gone, restore, error, busy } = useDeletedDocs(model, task, onRestored)
  if (gone.length === 0) return null
  const now = Date.now()
  return (
    <div data-deleted-docs="">
      <PaneHead title={t("docs.deletedCount", { count: gone.length })} open={open} onPress={() => setOpen(!open)} />
      <Fold open={open}>
        <ErrorLine className={PANE_INSET}>{error}</ErrorLine>
        {gone.map((doc) => (
          <PaneLine
            key={doc.latest.id}
            text={doc.name}
            hint={authorName(doc.latest.by)}
            note={compactAge(now - Date.parse(doc.latest.at))}
            tools={
              <Button
                variant="icon"
                busy={busy === doc.name}
                aria-label={t("docs.restoreDeleted")}
                title={t("docs.restoreDeleted")}
                onClick={() => void restore(doc)}
              >
                <Icon name="undo" />
              </Button>
            }
          />
        ))}
      </Fold>
    </div>
  )
}
