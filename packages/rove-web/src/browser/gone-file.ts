import { isGone } from "../artifacts/live-reload.ts"
import { findRenamed } from "../docs/doc-actions.tsx"
import { docSource } from "../docs/doc-source.ts"
import { DRAFTS } from "../editor/drafts/window-drafts.ts"
import { fileSource } from "../files/file-source.ts"
import { rowOf, rowsAround } from "../lib/every-row.ts"
import { remember } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { docOf, filePath, sourceOf } from "./browser-url.ts"
import { fileReader } from "./file-home.ts"

export async function goneFile(model: AppModel, taskId: string, url: string): Promise<boolean> {
  const task = rowOf(model, taskId)
  await DRAFTS.look()
  const name = docOf(url)
  if (task && name !== null) {
    const source = docSource(model, task, name)
    if (DRAFTS.has(source.key) || (await source.read()) !== null) return false
    return !(await findRenamed(model, task, name))
  }
  const path = filePath(url) ?? sourceOf(url)
  if (path === null) return false
  const at = fileReader(taskId, path, rowsAround(model, taskId))
  if (DRAFTS.has(fileSource(model, at.taskId, at.path).key)) return false
  try {
    await model.client.request("file.part", { ...at, offset: 0, length: 1 })
    return false
  } catch (err) {
    if (!isGone(err)) throw err
    await model.client
      .request("files.list", { taskId, refresh: true })
      .then((list) => remember(model, "files.list", { taskId }, list))
      .catch(() => {})
    return true
  }
}
