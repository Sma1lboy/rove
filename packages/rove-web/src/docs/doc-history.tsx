import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useMemo, useState } from "react"
import type { DocChanges, DocVersion, DocVersions, ListedHistory, RestoredText, TaskRow } from "rove-bridge/protocol"
import { parseUnifiedDiff } from "../diff/diff.ts"
import { PlainDiffLine } from "../diff/plain-diff-line.tsx"
import type { TextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import { compactAge } from "../inbox/inbox.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { copy } from "../rail/row-actions.tsx"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { DOC_CHANGE, DOC_CHANGES, DOC_VERSIONS, DOC_VERSION_ACTIONS } from "../ui/controls/editor.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT, PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { CK_AGE } from "../ui/review/checks.ts"
import { docErrorText } from "./doc-source.ts"

const POLL_MS = 5000
const MAX_ROWS = 400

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
  const wrote = await model.client.request<RestoredText>("doc.restoreVersion", {
    taskId,
    name: doc.source.name,
    version,
    ...(disk ? { base: disk.rev } : {}),
  })
  await doc.refresh()
  if ("conflict" in wrote) {
    toast(t("docs.changedMeanwhile"), "error")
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
  const patch = read.value?.patch
  const rows = useMemo(
    () => (patch ? parseUnifiedDiff(patch, name).filter((row) => row.kind !== "meta" && row.kind !== "file") : []),
    [patch, name],
  )
  if (read.code === "DOC_VERSION_GONE") return <p className={PLACEHOLDER_LINE}>{t("docs.versionGone")}</p>
  if (!read.value)
    return (
      <SectionPending failed={read.failed} error={read.error} rows={3} className="px-3" onRetry={() => read.reload()} />
    )
  if (patch === null) return <p className={PLACEHOLDER_LINE}>{t("editor.tooDifferent")}</p>
  if (rows.length === 0) return <p className={PLACEHOLDER_LINE}>{t("docs.sameText")}</p>
  return (
    <div className={DOC_CHANGES} data-align-skip="diff text: only changed lines carry a sign">
      {rows.slice(0, MAX_ROWS).map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: one version's changes never change
        <PlainDiffLine key={i} row={row} />
      ))}
      {rows.length > MAX_ROWS && (
        <p className={PLACEHOLDER_LINE}>{t("docs.moreLines", { count: rows.length - MAX_ROWS })}</p>
      )}
    </div>
  )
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
  const tasks = useStore(model.tasks)?.tasks
  const { by } = version
  const author = by.kind === "session" ? tasks?.find((row) => row.id === by.taskId) : undefined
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
        <span className={ROW_TITLE}>
          {authorName(by)} <span className="text-subtle-foreground">{versionNote(version)}</span>
        </span>
        <span className={CK_AGE}>{compactAge(now - Date.parse(version.at))}</span>
      </Button>
      <Fold open={open}>
        {seen &&
          (version.unsaved ? (
            <p className={PLACEHOLDER_LINE}>{t("docs.notKept")}</p>
          ) : (
            <Changes model={model} taskId={task.id} name={name} version={version} from={from} />
          ))}
        {(restorable || (author && author.id !== task.id)) && (
          <div className={DOC_VERSION_ACTIONS}>
            {restorable && (
              <Button
                size="sm"
                disabled={busy}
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

export function DeletedDocs({
  model,
  task,
  onRestored,
}: { model: AppModel; task: TaskRow; onRestored: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const list = useRemembered<{ docs: readonly ListedHistory[] }>(
    model,
    "doc.history",
    { taskId: task.id },
    { poll: POLL_MS },
  )
  const gone = (list.value?.docs ?? []).filter((doc) => doc.deleted && doc.text !== null)
  if (gone.length === 0) return null
  const now = Date.now()
  const restore = async ({ name, text }: ListedHistory) => {
    setError(null)
    try {
      await model.client.request("doc.restoreVersion", { taskId: task.id, name, version: text })
      list.reload()
      onRestored(name)
    } catch (err) {
      setError(docErrorText(err))
    }
  }
  return (
    <div className="pt-1" data-deleted-docs="">
      <Button
        variant="row"
        className={rowClass({ size: "file-narrow" })}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron right={!open} />
        <span className={`${ROW_TITLE} ${HINT}`}>{t("docs.deletedCount", { count: gone.length })}</span>
      </Button>
      <Fold open={open}>
        <ErrorLine className="px-2">{error}</ErrorLine>
        {gone.map((doc) => (
          <div key={doc.latest.id} className="flex items-center gap-2 px-2 py-0.5 font-mono text-meta">
            <span className={ROW_TITLE} title={authorName(doc.latest.by)}>
              {doc.name}
            </span>
            <span className={CK_AGE}>{compactAge(now - Date.parse(doc.latest.at))}</span>
            <Button size="sm" onClick={() => void restore(doc)}>
              {t("docs.restoreDeleted")}
            </Button>
          </div>
        ))}
      </Fold>
    </div>
  )
}
