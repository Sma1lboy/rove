import type { TaskRow } from "rove-bridge/protocol"
import { deliverToSession } from "../browser/browser-deliver.ts"
import { closeUrlTab, renameUrlTab } from "../browser/browser-tabs.ts"
import { docAddress } from "../browser/browser-url.ts"
import { moveDraft } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { editBrowserColumn, openBrowser } from "../panels/panel-state.ts"
import { copy } from "../rail/row-actions.tsx"
import { isNarrow } from "../shell/layout.ts"
import { type MenuItem, dialog, toast } from "../ui.ts"
import { TextDialog } from "../ui/controls/dialogs.tsx"
import { type DocRow, docErrorText, docKey } from "./doc-source.ts"
import { docEditing } from "./doc-views.ts"

const withExtension = (name: string): string => (/\.md$/i.test(name) ? name : `${name}.md`)

async function explained<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked
  } catch (err) {
    throw new Error(docErrorText(err))
  }
}

export const openDoc = (task: TaskRow, name: string): void => openBrowser(task.id, docAddress(name))

export function newDoc(model: AppModel, task: TaskRow, changed: () => void): void {
  dialog.set(
    <TextDialog
      title={t("docs.new")}
      submitLabel={t("docs.create")}
      onSubmit={async (typed) => {
        const asked = { taskId: task.id, name: withExtension(typed) }
        const { name } = await explained(model.client.request<{ name: string }>("doc.create", asked))
        docEditing.set(docKey(task, name), true)
        changed()
        openDoc(task, name)
      }}
    />,
  )
}

export function renameDoc(model: AppModel, task: TaskRow, from: string, changed: () => void): void {
  dialog.set(
    <TextDialog
      title={t("docs.renameTitle")}
      initial={from}
      submitLabel={t("docs.renameSubmit")}
      onSubmit={async (typed) => {
        const asked = { taskId: task.id, name: from, to: withExtension(typed) }
        const { name } = await explained(model.client.request<{ name: string }>("doc.rename", asked))
        docEditing.set(docKey(task, name), docEditing.get(docKey(task, from)) === true)
        moveDraft(docKey(task, from), docKey(task, name))
        editBrowserColumn(task.id, (col) => renameUrlTab(col, docAddress(from), docAddress(name)))
        changed()
      }}
    />,
  )
}

export function removeDoc(model: AppModel, task: TaskRow, name: string, changed: () => void): void {
  const failed = (err: unknown) => toast(docErrorText(err), "error")
  const ask = <T,>(op: string, args: Record<string, unknown>) =>
    model.client.request<T>(op, { taskId: task.id, ...args })
  void ask<{ trash: string }>("doc.remove", { name }).then(({ trash }) => {
    editBrowserColumn(task.id, (col) => closeUrlTab(col, docAddress(name)))
    changed()
    toast(t("docs.deleted", { name }), "info", {
      label: t("docs.undo"),
      of: trash,
      run: () => void ask("doc.restore", { trash }).then(changed, failed),
    })
  }, failed)
}

export async function addToMessage(model: AppModel, task: TaskRow, text: string, inline: boolean): Promise<void> {
  const added = await deliverToSession(model, task.id, { text, inline })
  if (!added) toast(t("docs.noInput"), "error")
  else if (isNarrow()) toast(t("docs.quoted"))
}

export function docMenu(
  model: AppModel,
  task: TaskRow,
  doc: Pick<DocRow, "name" | "path">,
  changed: () => void,
): MenuItem[] {
  return [
    { label: t("docs.mention"), run: () => void addToMessage(model, task, `${doc.path} `, true) },
    { label: t("docs.copyPath"), run: () => void copy(doc.path, doc.name) },
    { label: t("docs.rename"), section: "edit", run: () => renameDoc(model, task, doc.name, changed) },
    { label: t("docs.delete"), section: "edit", run: () => removeDoc(model, task, doc.name, changed) },
  ]
}
