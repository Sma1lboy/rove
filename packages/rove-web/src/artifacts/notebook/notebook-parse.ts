import { ARRAY, OBJECT, isKeyed, kindOf, parseJson, placeOf } from "../data/json-parse.ts"
import { keyText } from "../data/json-tree.ts"

export type Output =
  | { readonly kind: "text"; readonly text: string; readonly error: boolean }
  | {
      readonly kind: "image"
      readonly src: string
      readonly size: readonly [number, number] | null
      readonly backdrop: "light" | "dark" | null
    }
  | { readonly kind: "html"; readonly html: string; readonly setups: number }
  | { readonly kind: "markdown"; readonly text: string }
  | { readonly kind: "unknown"; readonly mime: string }

type Best = Output | { readonly kind: "setup"; readonly html: string }

export interface NotebookCell {
  readonly kind: "code" | "markdown" | "raw"
  readonly source: string
  readonly language: string
  readonly count: number | null
  readonly outputs: readonly Output[]
  readonly attachments: Readonly<Record<string, string>>
}

export interface Notebook {
  readonly cells: readonly NotebookCell[]
  readonly setups: readonly string[]
  readonly fault: { readonly line: number; readonly column: number } | null
  readonly problem: "json" | "shape" | null
}

type Obj = Record<string, unknown>
const obj = (value: unknown): Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : {}
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

function textIn(value: unknown): string {
  if (typeof value === "string") return value
  if (Array.isArray(value)) return value.filter((part) => typeof part === "string").join("")
  return ""
}

const IMAGE = /^image\/(?:png|jpe?g|gif|webp|bmp)$/
const LOADS_FROM_AWAY = /<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\//i

function setupOnly(html: string): boolean {
  if (!/<script\b/i.test(html)) return false
  return html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, "").trim() === ""
}

function pretty(value: unknown): string {
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value, null, 2) ?? ""
  } catch {
    return ""
  }
}

function pngSize(base64: string): readonly [number, number] | null {
  if (!base64.startsWith("iVBORw0KGgo")) return null
  let head: string
  try {
    head = atob(base64.slice(0, 32))
  } catch {
    return null
  }
  const at = (from: number) => [0, 1, 2, 3].reduce((sum, i) => sum * 256 + head.charCodeAt(from + i), 0)
  return head.length === 24 ? [at(16), at(20)] : null
}

function imageOf(mime: string, value: unknown, metadata: Obj): Output {
  const svg = mime === "image/svg+xml"
  const body = svg ? textIn(value) : textIn(value).replace(/\s/g, "")
  const { width, height } = obj(metadata[mime])
  const told = typeof width === "number" && typeof height === "number" && width > 0 && height > 0
  const backdrop = metadata.needs_background
  return {
    kind: "image",
    src: svg
      ? `data:${mime},${encodeURIComponent(body.replace(/[\ud800-\udfff]/gu, "\ufffd"))}`
      : `data:${mime};base64,${body}`,
    size: told ? [width, height] : mime === "image/png" ? pngSize(body) : null,
    backdrop: backdrop === "light" || backdrop === "dark" ? backdrop : null,
  }
}

export function bestOf(data: Obj, metadata: Obj = {}): Best | null {
  const mimes = Object.keys(data)
  const imageMime = mimes.find((mime) => IMAGE.test(mime))
  const image = imageMime ? imageOf(imageMime, data[imageMime], metadata) : null
  const html = textIn(data["text/html"])
  if (html && !(image && LOADS_FROM_AWAY.test(html)))
    return setupOnly(html) ? { kind: "setup", html } : { kind: "html", html, setups: 0 }
  if (textIn(data["image/svg+xml"])) return imageOf("image/svg+xml", data["image/svg+xml"], metadata)
  if (image) return image
  const markdown = textIn(data["text/markdown"])
  if (markdown) return { kind: "markdown", text: markdown }
  const latex = textIn(data["text/latex"])
    .trim()
    .replace(/^\\\[([\s\S]*)\\\]$/, "$$$$$1$$$$")
  if (latex) return { kind: "markdown", text: /^\$|^\\begin\{/.test(latex) ? latex : `$$\n${latex}\n$$` }
  const script = textIn(data["application/javascript"])
  if (script) return { kind: "setup", html: `<script>${script.replace(/<\/(?=script)/gi, "<\\/")}</script>` }
  if ("application/json" in data) return { kind: "text", text: pretty(data["application/json"]), error: false }
  const mime = "text/plain" in data ? "text/plain" : mimes.find((key) => key.startsWith("text/"))
  if (mime) return { kind: "text", text: textIn(data[mime]), error: false }
  return mimes[0] ? { kind: "unknown", mime: mimes[0] } : null
}

const OLD_KEYS: Readonly<Record<string, string>> = {
  text: "text/plain",
  html: "text/html",
  png: "image/png",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  latex: "text/latex",
  json: "application/json",
  javascript: "application/javascript",
}

const oldData = (output: Obj): Obj =>
  Object.fromEntries(Object.entries(OLD_KEYS).flatMap(([key, mime]) => (key in output ? [[mime, output[key]]] : [])))

const lastState = (line: string): string => {
  const end = line.replace(/\r+$/, "")
  return end.slice(end.lastIndexOf("\r") + 1)
}
const overwritten = (text: string): string => (text.includes("\r") ? text.split("\n").map(lastState).join("\n") : text)

function outputsOf(raw: unknown, setups: string[]): Output[] {
  const out: Output[] = []
  for (const value of list(raw)) {
    const output = obj(value)
    if (output.output_type === "stream") {
      const error = (output.name ?? output.stream) === "stderr"
      const last = out.at(-1)
      const text = textIn(output.text)
      if (last?.kind === "text" && last.error === error) out[out.length - 1] = { ...last, text: last.text + text }
      else out.push({ kind: "text", text, error })
    } else if (output.output_type === "error" || output.output_type === "pyerr") {
      const trace = list(output.traceback)
        .filter((line) => typeof line === "string")
        .join("\n")
      out.push({ kind: "text", text: trace || `${textIn(output.ename)}: ${textIn(output.evalue)}`, error: true })
    } else {
      const best = bestOf(output.data ? obj(output.data) : oldData(output), obj(output.metadata))
      if (best?.kind === "setup") setups.push(best.html)
      else if (best?.kind === "html") out.push({ ...best, setups: /<script\b/i.test(best.html) ? setups.length : 0 })
      else if (best) out.push(best)
    }
  }
  return out.map((output) => (output.kind === "text" ? { ...output, text: overwritten(output.text) } : output))
}

function cellOf(raw: unknown, language: string, setups: string[]): NotebookCell | null {
  const cell = obj(raw)
  const heading = cell.cell_type === "heading"
  const kind = heading ? "markdown" : cell.cell_type
  if (kind !== "code" && kind !== "markdown" && kind !== "raw") return null
  const attachments: Record<string, string> = {}
  for (const [name, bundle] of Object.entries(obj(cell.attachments))) {
    const best = bestOf(obj(bundle))
    if (best?.kind === "image") attachments[name] = best.src
  }
  const own = obj(obj(cell.metadata).vscode).languageId ?? cell.language
  const count = cell.execution_count ?? cell.prompt_number
  const source = textIn(cell.source ?? cell.input).replace(/\r\n/g, "\n")
  return {
    kind,
    source: heading ? `${"#".repeat(Math.min(Math.max(Math.trunc(Number(cell.level)) || 1, 1), 6))} ${source}` : source,
    language: (typeof own === "string" ? own : language).toLowerCase(),
    count: typeof count === "number" ? count : null,
    outputs: kind === "code" ? outputsOf(cell.outputs, setups) : [],
    attachments,
  }
}

function rawCells(text: string): { readonly cells: unknown[]; readonly meta: unknown; readonly at: number } {
  const tree = parseJson(text)
  const at = tree.fault?.at ?? 0
  const cells: unknown[] = []
  let meta: unknown
  if (tree.kinds.length === 0 || kindOf(tree, 0) !== OBJECT) return { cells, meta, at }
  const read = (node: number): unknown => {
    if ((tree.ends[node] as number) > at) return undefined
    try {
      return JSON.parse(text.slice(tree.starts[node], tree.ends[node]))
    } catch {
      return undefined
    }
  }
  for (let node = 1; node < (tree.nexts[0] as number); node = tree.nexts[node] as number) {
    const key = isKeyed(tree, node) ? keyText(tree, node) : ""
    if (key === "metadata") meta = read(node)
    if (key !== "cells" || kindOf(tree, node) !== ARRAY) continue
    for (let cell = node + 1; cell < (tree.nexts[node] as number); cell = tree.nexts[cell] as number)
      cells.push(read(cell))
  }
  return { cells, meta, at }
}

const EMPTY: Omit<Notebook, "problem"> = { cells: [], setups: [], fault: null }

export function parseNotebook(source: string): Notebook {
  const text = source.replace(/^\ufeff/, "")
  let root: Obj
  let fault: Notebook["fault"] = null
  try {
    root = obj(JSON.parse(text))
  } catch {
    const { cells, meta, at } = rawCells(text)
    fault = placeOf(text, at)
    if (cells.length === 0) return { ...EMPTY, fault, problem: "json" }
    root = { cells, metadata: meta }
  }
  const sheets = Array.isArray(root.worksheets) ? root.worksheets.flatMap((sheet) => list(obj(sheet).cells)) : null
  const raws = Array.isArray(root.cells) ? root.cells : sheets
  if (!raws) return { ...EMPTY, problem: "shape" }
  const meta = obj(root.metadata)
  const named = obj(meta.language_info).name ?? obj(meta.kernelspec).language
  const language = typeof named === "string" ? named : "python"
  const setups: string[] = []
  const cells = raws.flatMap((raw) => cellOf(raw, language, setups) ?? [])
  return { cells, setups, fault, problem: null }
}
