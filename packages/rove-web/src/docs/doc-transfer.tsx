import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useState } from "react"
import type { DiskText, DocExportPreview, TaskRow, TextWrite } from "rove-bridge/protocol"
import { withKept } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { dialog, toast } from "../ui.ts"
import { DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { DOC_FILES } from "../ui/controls/editor.ts"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT, PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { explained } from "./doc-source.ts"
import { PatchLines } from "./patch-lines.tsx"

const TYPING_MS = 300
const SHOWN = 100

const nameFrom = (path: string): string => {
  const base = path.trim().split(/[\\/]/).at(-1) ?? ""
  return base ? `${base.replace(/(?!^)\.[^.]*$/, "")}.md` : ""
}

function ImportDialog({ model, task, onDone }: { model: AppModel; task: TaskRow; onDone: (name: string) => void }) {
  const [path, setPath] = useState("")
  const [typed, setTyped] = useState("")
  const [typedName, setTypedName] = useState<string | null>(null)
  const { busy, error, submit } = useSubmit()
  const files = useRemembered<{ files: readonly string[] }>(model, "files.list", { taskId: task.id })
  const name = typedName ?? nameFrom(path)
  const found = useMemo(() => {
    const words = typed.trim().toLowerCase()
    const docs = (files.value?.files ?? []).filter((file) => /\.(?:md|markdown)$/i.test(file))
    return docs.filter((file) => file.toLowerCase().includes(words)).slice(0, SHOWN)
  }, [files.value, typed])
  return (
    <DialogShell title={t("docs.importTitle")} wide>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (!path.trim()) return
          void submit(async () => {
            const asked = { taskId: task.id, path: path.trim(), ...(name.trim() ? { name: name.trim() } : {}) }
            const made = await explained(model.client.request<{ name: string }>("doc.import", asked))
            onDone(made.name)
          })
        }}
      >
        <p className={HINT}>{t("docs.importLead")}</p>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("docs.importPath")}</span>
          <input
            className={INPUT}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            // biome-ignore lint/a11y/noAutofocus: the dialog has one thing to fill in first
            autoFocus
            placeholder={t("docs.importHint")}
            value={path}
            onChange={(e) => {
              setPath(e.target.value)
              setTyped(e.target.value)
            }}
          />
        </label>
        <div className={DOC_FILES} data-doc-files="">
          {!files.value ? (
            <SectionPending {...files} rows={5} className="px-2" onRetry={files.reload} />
          ) : found.length === 0 ? (
            <p className={PLACEHOLDER_LINE}>{t(typed.trim() ? "find.noFiles" : "docs.importNone")}</p>
          ) : (
            <div className={staleClass(files.stale)}>
              {found.map((file) => (
                <Button
                  key={file}
                  variant="row"
                  className={rowClass({ selected: file === path, size: "file" })}
                  title={file}
                  aria-pressed={file === path}
                  onClick={() => setPath(file)}
                >
                  <span className={ROW_TITLE}>{file}</span>
                </Button>
              ))}
            </div>
          )}
        </div>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("docs.importName")}</span>
          <input
            className={INPUT}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={name}
            onChange={(e) => setTypedName(e.target.value)}
          />
        </label>
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy} disabled={!path.trim()} submitLabel={t("docs.import")} />
      </form>
    </DialogShell>
  )
}

export function importDoc(model: AppModel, task: TaskRow, onDone: (name: string) => void): void {
  dialog.set(<ImportDialog model={model} task={task} onDone={onDone} />)
}

function ExportDialog({ model, task, name }: { model: AppModel; task: TaskRow; name: string }) {
  const [typed, setTyped] = useState<string | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const { busy, error, setError, submit } = useSubmit()
  useEffect(() => {
    if (typed === null) return
    const timer = window.setTimeout(() => setAsked(typed.trim() || null), TYPING_MS)
    return () => window.clearTimeout(timer)
  }, [typed])
  const params = { taskId: task.id, name, ...(asked ? { path: asked } : {}) }
  const read = useRemembered<DocExportPreview>(model, "doc.exportPreview", params)
  const shown = read.value
  const settled = shown && !read.stale && !read.failed && (typed === null || typed.trim() === asked)
  const same = shown?.base === shown?.rev
  const write = async () => {
    if (!shown) return
    const { path, rev, base } = shown
    const args = { taskId: task.id, name, path, rev, ...(base ? { base } : {}) }
    const wrote = await explained(
      /* act-ok: 3 export dialog has busy */
      model.client.request<TextWrite | { conflict: true; kept?: string }>("doc.export", args),
    ).catch((err) => {
      read.reload()
      throw err
    })
    if ("conflict" in wrote) {
      read.reload()
      throw new Error(withKept(t("docs.exportChanged"), wrote.kept))
    }
    toast(t("docs.exported", { path }))
  }
  return (
    <DialogShell title={t("docs.exportTitle", { name })} wide keeps>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (settled && !same) void submit(write)
        }}
      >
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("docs.exportPath")}</span>
          <input
            className={INPUT}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={typed ?? shown?.path ?? ""}
            onChange={(e) => {
              setError(null)
              setTyped(e.target.value)
            }}
          />
        </label>
        {!shown || read.failed ? (
          <SectionPending failed={read.failed} error={read.error} rows={2} onRetry={() => read.reload()} />
        ) : (
          <div className={staleClass(!settled)} aria-busy={!settled || undefined} data-export-preview="">
            <p className={HINT}>
              {t(same ? "docs.exportSame" : shown.base === null ? "docs.exportNew" : "docs.exportOver")}
            </p>
            {!same && shown.base !== null && shown.patch !== null && <PatchLines patch={shown.patch} name={name} />}
            {!same && shown.base !== null && shown.patch === null && (
              <p className={PLACEHOLDER_LINE}>{t("editor.tooDifferent")}</p>
            )}
          </div>
        )}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions
          busy={busy}
          disabled={!settled || same}
          submitLabel={t(shown && shown.base !== null && !same ? "docs.exportReplace" : "docs.exportWrite")}
        />
      </form>
    </DialogShell>
  )
}

export function exportDoc(model: AppModel, task: TaskRow, name: string): void {
  dialog.set(<ExportDialog model={model} task={task} name={name} />)
}

export async function downloadDoc(model: AppModel, task: TaskRow, name: string): Promise<void> {
  const { doc } = await model.client.request<{ doc: DiskText | null }>("doc.read", { taskId: task.id, name })
  if (!doc) throw new Error(t("docs.gone"))
  if (doc.readOnly) throw new Error(t(doc.readOnly === "too-large" ? "docs.tooLarge" : "docs.notText"))
  const url = URL.createObjectURL(new Blob([doc.text], { type: "text/markdown;charset=utf-8" }))
  const link = Object.assign(document.createElement("a"), { href: url, download: name })
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
