import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import {
  type SearchEnd,
  type SearchFile,
  type SearchHit,
  mergeSearchFiles,
} from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { createStore, useStore } from "../store.ts"

const TYPING_MS = 200
const FRESH_MS = 10_000
const REST = 20
const REST_AFTER_CHANGE = 5

export interface Asked {
  readonly query: string
  readonly matchCase: boolean
  readonly wholeWord: boolean
  readonly regex: boolean
  readonly dir: string | null
}

export interface TextSearch extends Asked {
  readonly state: "idle" | "running" | "cut" | "done" | "failed"
  readonly files: readonly SearchFile[]
  readonly stale: boolean
  readonly end: SearchEnd | null
  readonly error: string | null
  readonly at: number
  readonly took: number
  readonly closed: ReadonlySet<string>
  readonly cursor: number
}

const FRESH: TextSearch = {
  query: "",
  matchCase: false,
  wholeWord: false,
  regex: false,
  dir: null,
  state: "idle",
  files: [],
  stale: false,
  end: null,
  error: null,
  at: 0,
  took: 0,
  closed: new Set(),
  cursor: 0,
}

const searches = createStore<Readonly<Record<string, TextSearch>>>({})
const live = new Map<string, { readonly token: string; readonly timer: ReturnType<typeof setTimeout> }>()

export const textSearch = (taskId: string): TextSearch => searches.get()[taskId] ?? FRESH
export const useTextSearch = (taskId: string): TextSearch => useStore(searches)[taskId] ?? FRESH

export function editSearch(taskId: string, change: Partial<TextSearch>): void {
  searches.set({ ...searches.get(), [taskId]: { ...textSearch(taskId), ...change } })
}

function halt(client: BridgeClient, taskId: string): void {
  const run = live.get(taskId)
  if (!run) return
  clearTimeout(run.timer)
  live.delete(taskId)
  client.request("files.searchStop", { search: run.token }).catch(() => {})
}

function failure(err: unknown): string {
  if (err instanceof BridgeRequestError && err.code === "BAD_PATTERN") return t("find.badPattern")
  return requestErrorText(err)
}

function start(client: BridgeClient, taskId: string, wait: number, again = false, quiet = false): void {
  halt(client, taskId)
  const { query, matchCase, wholeWord, regex, dir } = textSearch(taskId)
  const token = crypto.randomUUID()
  const mine = () => live.get(taskId)?.token === token
  let fresh = true
  let held: readonly SearchFile[] = []
  let asked = 0
  const show = (batch: readonly SearchFile[]) => {
    if (quiet) {
      held = mergeSearchFiles(held, batch)
      return
    }
    const files = fresh ? batch : mergeSearchFiles(textSearch(taskId).files, batch)
    editSearch(taskId, { files, stale: false, ...(fresh && !again ? { closed: new Set(), cursor: 0 } : {}) })
    fresh = false
  }
  const ask = () => {
    asked = Date.now()
    const args = { taskId, search: token, query, matchCase, wholeWord, regex, ...(dir ? { dir } : {}) }
    client
      .request<SearchEnd>("files.search", args, (line) => mine() && show(JSON.parse(line) as SearchFile[]))
      .then(
        (end) => {
          if (!mine()) return
          live.delete(taskId)
          if (quiet) swapResults(taskId, held)
          else if (fresh) show([])
          const at = Date.now()
          editSearch(taskId, { state: "done", end, error: null, at, took: at - asked })
        },
        (err) => {
          if (!mine()) return
          live.delete(taskId)
          if (quiet) return editSearch(taskId, { at: Date.now() })
          const error = failure(err)
          if (fresh) return editSearch(taskId, { state: "failed", files: [], stale: false, error })
          const { files } = textSearch(taskId)
          const end = { matches: countHits(files), files: files.length }
          editSearch(taskId, { state: "done", end, error, at: Date.now(), took: Date.now() - asked })
        },
      )
  }
  if (!quiet)
    editSearch(taskId, { state: "running", stale: textSearch(taskId).files.length > 0, end: null, error: null })
  live.set(taskId, { token, timer: setTimeout(ask, wait) })
}

export function askSearch(client: BridgeClient, taskId: string, change: Partial<Asked>): void {
  editSearch(taskId, change)
  if (textSearch(taskId).query.trim()) {
    start(client, taskId, TYPING_MS)
    return
  }
  halt(client, taskId)
  editSearch(taskId, { state: "idle", files: [], stale: false, end: null, error: null, cursor: 0 })
}

export function stopSearch(client: BridgeClient, taskId: string): void {
  if (textSearch(taskId).state !== "running") return
  halt(client, taskId)
  const { files: shown, stale } = textSearch(taskId)
  const files = stale ? [] : shown
  editSearch(taskId, {
    state: "done",
    files,
    stale: false,
    end: { matches: countHits(files), files: files.length, stopped: true },
    at: Date.now(),
  })
}

export function retrySearch(client: BridgeClient, taskId: string): void {
  start(client, taskId, 0)
}

function apart(row: ResultRow, on: ResultRow): number {
  if (row.file.path !== on.file.path || row.kind !== on.kind) return Number.POSITIVE_INFINITY
  if (row.kind === "file" || on.kind === "file") return 0
  const lines = Math.abs(row.hit.line - on.hit.line)
  if (row.hit.text === on.hit.text) return lines
  return lines === 0 ? Number.MAX_VALUE : Number.POSITIVE_INFINITY
}

function swapResults(taskId: string, files: readonly SearchFile[]): void {
  const was = textSearch(taskId)
  if (JSON.stringify(was.files) === JSON.stringify(files)) return
  const on = resultRows(was.files, was.closed)[was.cursor]
  const gaps = on ? resultRows(files, was.closed).map((row) => apart(row, on)) : []
  const least = gaps.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY)
  const at = Number.isFinite(least) ? gaps.indexOf(least) : -1
  editSearch(taskId, { files, cursor: at < 0 ? was.cursor : at })
}

export function refreshSearch(client: BridgeClient, taskId: string, changed: boolean): void {
  const { state, end, at, took } = textSearch(taskId)
  if (state !== "done" || end?.stopped || live.has(taskId)) return
  if (Date.now() - at >= took * (changed ? REST_AFTER_CHANGE : REST)) start(client, taskId, 0, true, true)
}

export function resumeSearch(client: BridgeClient, taskId: string): () => void {
  const { state, at } = textSearch(taskId)
  if (state === "cut" || (state === "done" && Date.now() - at > FRESH_MS)) start(client, taskId, 0, true)
  return () => {
    const running = textSearch(taskId).state === "running"
    halt(client, taskId)
    if (running) editSearch(taskId, { state: "cut" })
  }
}

export const countHits = (files: readonly SearchFile[]): number =>
  files.reduce((sum, file) => sum + file.hits.length + (file.more ?? 0), 0)

export type ResultRow =
  | { readonly kind: "file"; readonly file: SearchFile; readonly open: boolean }
  | { readonly kind: "hit"; readonly file: SearchFile; readonly hit: SearchHit }

export function resultRows(files: readonly SearchFile[], closed: ReadonlySet<string>): ResultRow[] {
  return files.flatMap((file): ResultRow[] => {
    const open = !closed.has(file.path)
    return [
      { kind: "file", file, open },
      ...(open ? file.hits.map((hit) => ({ kind: "hit" as const, file, hit })) : []),
    ]
  })
}

const LEAD_CHARS = 24

export function hitText({ text, ranges }: SearchHit, room = LEAD_CHARS * 2): Pick<SearchHit, "text" | "ranges"> {
  const indent = text.length - text.trimStart().length
  const [first = 0, last = first] = ranges[0] ?? []
  const spare = room - displayWidth(text.slice(first, last))
  const before = Math.max(0, Math.min(LEAD_CHARS, Math.floor(spare / 3)))
  const lead = displayWidth(text.slice(indent, first))
  const from = lead > Math.min(LEAD_CHARS * 2, spare) ? first - before : Math.min(indent, first)
  const dots = from > indent ? "…" : ""
  return {
    text: dots + text.slice(from),
    ranges: ranges.map(([a, b]) => [a - from + dots.length, b - from + dots.length] as const),
  }
}
