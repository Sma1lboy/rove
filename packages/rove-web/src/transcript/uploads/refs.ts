import { nextPlaceholderIndex } from "@sma1lboy/rove-core/lib/pure/attachment-placeholders.ts"
import { isCommitAsk } from "@sma1lboy/rove-core/lib/pure/pr/commit-ask.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { draftKey, getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
import { ATTACH, boxAt, restoreInto } from "./boxes.ts"
import type { Attachment, StoredFile } from "./types.ts"

const LABEL: Record<string, string> = { image: "images", pdf: "pdf" }
const KIND: Record<string, string> = { images: "image", pdf: "pdf", files: "file" }
const REF_LINE = /^(images|pdf|files)\[(\d+)\]: ((?:\/|[A-Za-z]:[\\/]).+)$/
const STORED =
  /[\\/]attachments[\\/](?:(?:attach|paste)-\d{8}-[0-9a-f]+(?:-[\p{L}\p{N}_-]+)?|transcript-[0-9a-f]+)\.[a-z0-9]{1,10}$/iu

export const isStored = (path: string): boolean => STORED.test(path)

export const storedFile = (path: string, kind?: string): StoredFile => ({
  path,
  name: (path.split(/[\\/]/).pop() ?? path).replace(/^attach-\d{8}-[^-.]+-/, ""),
  kind: kind ?? (/\.(?:png|jpe?g|gif|webp)$/i.test(path) ? "image" : /\.pdf$/i.test(path) ? "pdf" : "file"),
})

export interface Said {
  readonly text: string
  readonly images?: readonly string[]
  readonly files?: readonly string[]
}

interface Ref {
  readonly index: number
  readonly file: StoredFile
}

function refOf(line: string): Ref | undefined {
  const [, label = "", index = "", path = ""] = REF_LINE.exec(line.trimEnd()) ?? []
  return path ? { index: Number(index), file: storedFile(path, KIND[label]) } : undefined
}

function endingRefs(text: string): { readonly before: string; readonly files: readonly StoredFile[] } {
  const lines = text.trimEnd().split("\n")
  const refs: Ref[] = []
  let at = lines.length
  for (let ref = refOf(lines[at - 1] ?? ""); ref; ref = refOf(lines[at - 1] ?? "")) {
    if (refs[0] && ref.index !== refs[0].index - 1) break
    refs.unshift(ref)
    at--
  }
  const before = lines.slice(0, at).join("\n")
  const first = refs[0]?.index
  return first === 0 || first === nextPlaceholderIndex(before)
    ? { before, files: refs.map(({ file }) => file) }
    : { before: text, files: [] }
}

const storedOf = (line = ""): StoredFile | undefined => {
  const file = refOf(line)?.file
  return file && isStored(file.path) ? file : undefined
}

export function splitRefs(said: Said): { readonly text: string; readonly files: readonly StoredFile[] } {
  const ending = endingRefs(said.text)
  const files: StoredFile[] = []
  const lines = ending.before.split("\n")
  const kept: string[] = []
  for (let i = 0; i < lines.length; ) {
    const block: StoredFile[] = []
    for (let file = storedOf(lines[i]); file; file = storedOf(lines[i + block.length])) block.push(file)
    const next = i + block.length
    const alone = (lines[i - 1] ?? "").trim() === "" || lines.slice(next).every((line) => line.trim() === "")
    if (block.length > 0 && alone) files.push(...block)
    else kept.push(...lines.slice(i, Math.max(next, i + 1)))
    i = Math.max(next, i + 1)
  }
  files.push(...ending.files)
  const inText = files.length > 0
  for (const path of [...(said.images ?? []), ...(said.files ?? [])])
    if (!files.some((file) => file.path === path)) files.push(storedFile(path))
  return { text: files.length > 0 ? (inText ? kept.join("\n") : said.text).trim() : said.text, files }
}

export const shortAsk = (text: string): string => (isCommitAsk(text) ? t("files.commitAsked") : text)

export function quoteOf(said: Said): string {
  const { text, files } = splitRefs(said)
  return shortAsk(text) || files.map((file) => file.name).join(", ")
}

export function withRefs(prompt: string, attachments: readonly Attachment[]): string {
  const stored = attachments.filter((a) => a.path !== undefined)
  if (stored.length === 0) return prompt
  const refs = stored.map((a, i) => `${LABEL[a.kind ?? "image"] ?? "files"}[${i}]: ${a.path}`).join("\n")
  return prompt.trim() ? `${prompt}\n\n${refs}` : refs
}

export function backToComposer(
  model: Pick<AppModel, "client">,
  taskId: string,
  tabId: string,
  back: readonly Said[],
  { after = false, gap = "\n" }: { readonly after?: boolean; readonly gap?: string } = {},
): void {
  if (back.length === 0) return
  const key = draftKey(taskId, tabId)
  const said = back.map(splitRefs)
  const texts = said.map(({ text }) => text)
  const typed = getDraft(key)
  const all = after ? [typed.trimEnd(), ...texts] : [...texts, typed]
  setDraft(key, all.filter((text) => text.trim() !== "").join(gap))
  const files = said.flatMap((one) => one.files)
  restoreInto(model, boxAt(`${ATTACH}${key}`), files, taskId, !after)
}

export function inComposer(key: string, text: string): boolean {
  const said = splitRefs({ text })
  const held = said.files.length > 0 ? boxAt(`${ATTACH}${key}`).list.get() : []
  return (
    getDraft(key).includes(said.text.trim()) && said.files.every((file) => held.some((one) => one.path === file.path))
  )
}
