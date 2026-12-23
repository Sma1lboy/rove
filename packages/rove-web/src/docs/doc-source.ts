import type { DiskText, TaskRow, TextWrite } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import type { TextSource } from "../editor/text-doc.ts"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"

export interface DocRow {
  readonly name: string
  readonly path: string
  readonly size: number
  readonly modifiedAt: string
}

export interface DocList {
  readonly dir: string
  readonly docs: readonly DocRow[]
}

export interface DocSource extends TextSource {
  path(): string
}

export const docKey = (task: TaskRow, name: string): string =>
  `doc:${task.machine?.id ?? ""}|${task.repoId ?? task.repo}|${name}`

export function docErrorText(err: unknown): string {
  const code = err instanceof BridgeRequestError ? err.code : ""
  if (code === "DOC_EXISTS") return t("docs.exists")
  if (code === "DOC_BAD_NAME") return t("docs.badName")
  if (code === "DOC_NOT_FOUND") return t("docs.gone")
  if (code === "DOC_VERSION_GONE") return t("docs.versionGone")
  if (code === "DOC_CHANGED") return t("docs.changedSince")
  if (code === "DOC_FILE_MISSING") return t("docs.fileMissing")
  if (code === "FILE_READ_ONLY") return t("editor.locked")
  if (code === "DOC_FILE_NOT_TEXT") return t("docs.fileNotText")
  return requestErrorText(err).replace(/^[A-Z][A-Z_]+: /, "")
}

export async function explained<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked
  } catch (err) {
    throw new Error(docErrorText(err))
  }
}

export function docSource(model: AppModel, task: TaskRow, name: string): DocSource {
  let path = name
  const taskId = task.id
  return {
    key: docKey(task, name),
    name,
    path: () => path,
    async read(known) {
      type Reply = { doc: (DiskText & { path: string }) | { unchanged: true } | null }
      const { doc } = await model.client.request<Reply>("doc.read", { taskId, name, ...(known ? { known } : {}) })
      if (!doc) return null
      if ("unchanged" in doc) return "unchanged"
      path = doc.path
      return doc
    },
    write: (text, base, force) =>
      model.client.request<TextWrite>("doc.write", {
        taskId,
        name,
        text,
        ...(base === null ? {} : { base }),
        ...(force ? { force } : {}),
      }),
  }
}
