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
  closed: new Set(),
  cursor: 0,
}

const searches = createStore<Readonly<Record<string, TextSearch>>>({})
export const searchAsked = createStore<string | null>(null)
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

function start(client: BridgeClient, taskId: string, wait: number, again = false): void {
  halt(client, taskId)
  const { query, matchCase, wholeWord, regex, dir } = textSearch(taskId)
  const token = crypto.randomUUID()
  const mine = () => live.get(taskId)?.token === token
  let fresh = true
  const show = (batch: readonly SearchFile[]) => {
    const files = fresh ? batch : mergeSearchFiles(textSearch(taskId).files, batch)
    editSearch(taskId, { files, stale: false, ...(fresh && !again ? { closed: new Set(), cursor: 0 } : {}) })
    fresh = false
  }
  const ask = () => {
    const args = { taskId, search: token, query, matchCase, wholeWord, regex, ...(dir ? { dir } : {}) }
    client
      .request<SearchEnd>("files.search", args, (line) => mine() && show(JSON.parse(line) as SearchFile[]))
      .then(
        (end) => {
          if (!mine()) return
          if (fresh) show([])
          live.delete(taskId)
          editSearch(taskId, { state: "done", end, at: Date.now() })
        },
        (err) => {
          if (!mine()) return
          live.delete(taskId)
          editSearch(taskId, { state: "failed", files: [], stale: false, error: failure(err) })
        },
      )
  }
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

export function resumeSearch(client: BridgeClient, taskId: string): () => void {
  const { state, at } = textSearch(taskId)
  if (state === "cut" || (state === "done" && Date.now() - at > FRESH_MS)) start(client, taskId, 0, true)
  return () => {
    if (textSearch(taskId).state !== "running") return
    halt(client, taskId)
    editSearch(taskId, { state: "cut" })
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

export function hitText({ text, ranges }: SearchHit): Pick<SearchHit, "text" | "ranges"> {
  const indent = text.length - text.trimStart().length
  const first = ranges[0]?.[0] ?? 0
  const from = first - indent > LEAD_CHARS * 2 ? first - LEAD_CHARS : Math.min(indent, first)
  const lead = from > indent ? "…" : ""
  return {
    text: lead + text.slice(from),
    ranges: ranges.map(([a, b]) => [a - from + lead.length, b - from + lead.length] as const),
  }
}
