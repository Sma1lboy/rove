import type { ListedHistory, TaskRow } from "rove-bridge/protocol"
import { deliverToSession } from "../browser/browser-deliver.ts"
import { closeUrlTab, renameUrlTab } from "../browser/browser-tabs.ts"
import { docAddress } from "../browser/browser-url.ts"
import { moveDraft, savedFirst } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { ahead, lastReply } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { editBrowserColumn } from "../panels/panel-state.ts"
import { isNarrow } from "../shell/layout.ts"
import { type MenuItem, dialog, toast } from "../ui.ts"
import { TextDialog } from "../ui/controls/dialogs.tsx"
import { copy } from "../ui/copy-text.ts"
import { openDoc } from "./doc-links.tsx"
import { shareDoc } from "./doc-share.tsx"
import { type DocList, type DocRow, docErrorText, docKey, explained } from "./doc-source.ts"
import { downloadDoc, exportDoc } from "./doc-transfer.tsx"
import { docEditing } from "./doc-views.ts"
import { moveNotes } from "./notes/doc-notes.ts"

const withExtension = (name: string): string => (/\.md$/i.test(name) ? name : `${name}.md`)

export function newDoc(model: AppModel, task: TaskRow, changed: () => void): void {
  dialog.set(
    <TextDialog
      title={t("docs.new")}
      fileName
      placeholder={t("docs.nameHint")}
      submitLabel={t("docs.create")}
      onSubmit={async (typed) => {
        const asked = { taskId: task.id, name: withExtension(typed) }
        const { name } = await explained(model.client.request<{ name: string }>("doc.create", asked))
        docEditing.set(docKey(task, name), true)
        changed()
        openDoc(task.id, name)
      }}
    />,
  )
}

export function followRename(task: TaskRow, from: string, to: string): void {
  docEditing.set(docKey(task, to), docEditing.get(docKey(task, from)) === true)
  moveDraft(docKey(task, from), docKey(task, to))
  moveNotes(docKey(task, from), docKey(task, to))
  editBrowserColumn(task.id, (col) => renameUrlTab(col, docAddress(from), docAddress(to)))
}

export async function findRenamed(model: AppModel, task: TaskRow, name: string): Promise<string | undefined> {
  const { docs } = await model.client.request<{ docs: readonly ListedHistory[] }>("doc.history", { taskId: task.id })
  return docs.find((doc) => !doc.deleted && doc.was?.includes(name))?.name
}

export function renameDoc(model: AppModel, task: TaskRow, from: string, changed: () => void): void {
  dialog.set(
    <TextDialog
      title={t("docs.renameTitle")}
      initial={from}
      fileName
      submitLabel={t("docs.renameSubmit")}
      onSubmit={async (typed) => {
        const asked = { taskId: task.id, name: from, to: withExtension(typed) }
        const { name } = await explained(model.client.request<{ name: string }>("doc.rename", asked))
        followRename(task, from, name)
        changed()
      }}
    />,
  )
}

export function removeDoc(model: AppModel, task: TaskRow, name: string, changed: () => void): void {
  const failed = (err: unknown) => toast(docErrorText(err), "error")
  const ask = <T,>(op: string, args: Record<string, unknown>) =>
    model.client.request<T>(op, { taskId: task.id, ...args })
  const params = { taskId: task.id }
  const original = lastReply<DocList>(model, "doc.list", params)?.docs.find((doc) => doc.name === name)
  editBrowserColumn(task.id, (col) => closeUrlTab(col, docAddress(name)))
  void ahead<DocList, { trash: string }>(
    model,
    "doc.list",
    params,
    (now) => ({ ...now, docs: now.docs.filter((doc) => doc.name !== name) }),
    () => ask<{ trash: string }>("doc.remove", { name }),
  ).then(({ trash }) => {
    changed()
    toast(t("docs.deleted", { name }), "info", {
      label: t("docs.undo"),
      of: trash,
      run: () =>
        void ahead<DocList, unknown>(
          model,
          "doc.list",
          params,
          (now) =>
            original && !now.docs.some((doc) => doc.name === original.name)
              ? { ...now, docs: [...now.docs, original] }
              : now,
          () => ask("doc.restore", { trash }),
        ).then(changed, failed),
    })
  }, failed)
}

export async function addToMessage(
  model: AppModel,
  task: Pick<TaskRow, "id">,
  text: string,
  inline: boolean,
): Promise<boolean> {
  const added = await deliverToSession(model, task.id, { text, inline })
  if (added === "none") toast(t("docs.noInput"), "error")
  else if (added === "sent" && isNarrow()) toast(t("docs.quoted"))
  return added === "sent"
}

export async function whySaveFirst(key: string): Promise<string | null> {
  const left = await savedFirst(key)
  if (left === null) return null
  if (left === "draft") return t("docs.openFirst")
  if (left.conflict) return t("docs.settleFirst")
  if (left.error) return t("editor.notSaved", { error: left.error })
  return t(left.held ? "editor.held" : "docs.openFirst")
}

const saved = (task: TaskRow, name: string, run: () => void) => () =>
  void whySaveFirst(docKey(task, name)).then((why) => (why ? toast(why, "error") : run()))

export const shareSaved = (model: AppModel, task: TaskRow, name: string) =>
  saved(task, name, () => shareDoc(model, task, name))

export function docMenu(
  model: AppModel,
  task: TaskRow,
  doc: Pick<DocRow, "name" | "path">,
  changed: () => void,
): MenuItem[] {
  return [
    { label: t("docs.mention"), run: () => void addToMessage(model, task, `${doc.path} `, true) },
    { label: t("docs.copyPath"), run: () => void copy(doc.path, doc.name) },
    { label: t("docs.share"), section: "out", run: shareSaved(model, task, doc.name) },
    { label: t("docs.export"), section: "out", run: saved(task, doc.name, () => exportDoc(model, task, doc.name)) },
    {
      label: t("docs.download"),
      section: "out",
      run: saved(
        task,
        doc.name,
        () => void downloadDoc(model, task, doc.name).catch((err: unknown) => toast(docErrorText(err), "error")),
      ),
    },
    { label: t("docs.rename"), section: "edit", run: () => renameDoc(model, task, doc.name, changed) },
    {
      label: t("docs.delete"),
      section: "danger",
      danger: true,
      run: () => removeDoc(model, task, doc.name, changed),
    },
  ]
}
