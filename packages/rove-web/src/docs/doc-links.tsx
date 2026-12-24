import { parseFileQuery } from "@sma1lboy/rove-core/lib/pure/files/file-query.ts"
import { type ReactNode, useMemo } from "react"
import { docAddress } from "../browser/browser-url.ts"
import { fileHome } from "../browser/file-home.ts"
import { type FilePlace, placeOf } from "../browser/file-jump.ts"
import type { OpenPath } from "../editor/rich/links.ts"
import { rowsAround } from "../lib/every-row.ts"
import { requestRemembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { openBrowser, openFile } from "../panels/panel-state.ts"
import { PathLinksContext } from "../transcript/markdown/markdown-body.tsx"
import type { DocList } from "./doc-source.ts"

const LIST_MS = 5000
const MAYBE_DOC = /\/docs\/[^/]+\/[^/]+\.md$/i

export const openDoc = (taskId: string, name: string, place?: FilePlace): void =>
  openBrowser(taskId, docAddress(name), { place })

const split = (path: string) => {
  const at = path.lastIndexOf("/")
  return { dir: path.slice(0, Math.max(0, at)), name: path.slice(at + 1) }
}

export function pathFromFile(file: string, typed: string): string | null {
  if (!typed || /^~|\/$|(?:^|\/)\.{1,2}$/.test(typed)) return null
  const full = typed.startsWith("/")
  const parts = full ? [] : split(file).dir.split("/").filter(Boolean)
  for (const part of typed.split("/")) {
    if (part === "..") {
      if (parts.pop() === undefined) return null
    } else if (part && part !== ".") parts.push(part)
  }
  return `${full || file.startsWith("/") ? "/" : ""}${parts.join("/")}`
}

export function openLinkedFile(model: AppModel, taskId: string, path: string, place?: FilePlace): void {
  const file = () => {
    const home = path.startsWith("/") ? fileHome(path, rowsAround(model, taskId), taskId) : null
    openFile(taskId, home?.task.id === taskId ? home.rel : path, place)
  }
  const { dir, name } = split(path)
  const open = (list: DocList) => (list.dir === dir ? openDoc(taskId, name, place) : file())
  if (path.startsWith("/") && MAYBE_DOC.test(path))
    void requestRemembered<DocList>(model, "doc.list", { taskId }, { freshMs: LIST_MS }).then(open, file)
  else file()
}

export const fileLinks =
  (model: AppModel, taskId: string, file: string): OpenPath =>
  (typed) => {
    const { text, line, column } = parseFileQuery(typed)
    const path = pathFromFile(file, text)
    return path ? () => openLinkedFile(model, taskId, path, placeOf(line, column)) : null
  }

export const docLinks = (model: AppModel, taskId: string, list: DocList | undefined): OpenPath => {
  const names = new Set(list?.docs.map((doc) => doc.name))
  return (typed) => {
    const { text, line, column } = parseFileQuery(typed)
    if (text.startsWith("/")) return fileLinks(model, taskId, "/")(typed)
    const path = list ? pathFromFile(`${list.dir}/`, text) : null
    if (!path) return null
    const { dir, name } = split(path)
    return dir === list?.dir && names.has(name) ? () => openDoc(taskId, name, placeOf(line, column)) : null
  }
}

export function DocLinks({
  model,
  taskId,
  shown,
  children,
}: { model: AppModel; taskId: string; shown: boolean; children: ReactNode }) {
  const { value } = useRemembered<DocList>(model, "doc.list", { taskId }, { poll: shown ? LIST_MS : undefined })
  const key = JSON.stringify([value?.dir, value?.docs.map((doc) => doc.name)])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list is a new object on every read, its names are what the links hang on
  const links = useMemo(() => docLinks(model, taskId, value), [model, taskId, key])
  return <PathLinksContext.Provider value={links}>{children}</PathLinksContext.Provider>
}
