import { join } from "node:path"
import type {
  DocAuthor,
  DocFollowWhy,
  DocFollower,
  DocNotice,
  DocSpan,
  DocVersion,
} from "../contracts/doc-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { type DocChange, DocHistory, onDocChange, onDocMove } from "./doc-history.ts"
import { HistoryFiles } from "./history-index.ts"

const FILE = "follows.json"
const MAX_FOLLOWS = 500
const MAX_SPANS = 20
const MAX_DOCS = 8
const MAX_SECTIONS = 6
const MAX_WORDS = 80
const DIFF_BUDGET_MS = 1_500
const INTRO =
  "[ROVE DOCS] Project documents you quoted, edited or were given notes on have changed since you last heard about them. This is for your information, not a request: read a document again before you rely on it."

interface Follow {
  readonly name: string
  readonly taskId: string
  readonly tabId: string | null
  readonly why: DocFollowWhy
  readonly off?: true
  readonly since?: number
  readonly spans: readonly DocSpan[]
}

const isFollow = (raw: unknown): raw is Follow => {
  const row = raw as Partial<Follow> | null
  return (
    typeof row?.name === "string" &&
    typeof row.taskId === "string" &&
    (row.tabId === null || typeof row.tabId === "string") &&
    Array.isArray(row.spans)
  )
}

const isTab = (row: Follow, taskId: string, tabId: string | undefined): boolean =>
  row.taskId === taskId && (row.tabId === null || tabId === undefined || row.tabId === tabId)

const quoted = (words: string): string => {
  const line = words.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim()
  return JSON.stringify(line.length > MAX_WORDS ? `${line.slice(0, MAX_WORDS - 1)}…` : line)
}

const listed = (words: readonly string[], most: number): string => {
  const all = [...new Set(words)]
  const rest = all.length - most
  return [...all.slice(0, most), ...(rest > 0 ? [`${rest} more`] : [])].join(", ")
}

const authorOf = (by: DocAuthor): string =>
  by.kind === "person"
    ? "the person using Rove"
    : by.kind === "session"
      ? `session ${quoted(by.title)}`
      : "an author Rove could not name"

function joined(spans: readonly DocSpan[], next: DocSpan): DocSpan[] {
  const all: DocSpan[] = []
  for (const span of [...spans, next].sort((a, b) => a.to - b.to)) {
    const last = all.at(-1)
    if (last && last.to >= (span.from ?? 0)) {
      const from = last.from === null || span.from === null ? null : Math.min(last.from, span.from)
      all[all.length - 1] = { from, to: span.to }
    } else all.push(span)
  }
  const [first, second, ...rest] = all
  return first && second && all.length > MAX_SPANS ? [{ from: first.from, to: second.to }, ...rest] : all
}

export class DocFollows {
  private readonly files: HistoryFiles

  constructor(
    readonly folder: string,
    private readonly history: DocHistory = DocHistory.of(folder),
    private readonly budgetMs = DIFF_BUDGET_MS,
  ) {
    this.files = new HistoryFiles(folder)
  }

  private rows(): Follow[] {
    const raw = this.files.readJson(FILE)
    return Array.isArray(raw) ? raw.filter(isFollow) : []
  }

  private save(rows: readonly Follow[]): void {
    this.files.saveJson(FILE, rows.slice(-MAX_FOLLOWS))
  }

  private put(name: string, taskId: string, tabId: string | null, next: (row: Follow | undefined) => Follow): void {
    const rows = this.rows()
    const at = rows.findIndex((row) => row.name === name && row.taskId === taskId && row.tabId === tabId)
    if (at < 0) rows.push(next(undefined))
    else rows[at] = next(rows[at])
    this.save(rows)
  }

  follow(name: string, taskId: string, tabId: string, why?: DocFollowWhy): void {
    this.history.observe()
    const latest = this.history.told(name)
    this.put(name, taskId, tabId, (row) => ({
      name,
      taskId,
      tabId,
      why: why ?? row?.why ?? "quoted",
      since: row && !row.off ? row.since : latest,
      spans: row?.off ? [] : (row?.spans ?? []),
    }))
  }

  unfollow(name: string, taskId: string, tabId: string): void {
    this.put(name, taskId, tabId, (row) => ({
      name,
      taskId,
      tabId,
      why: row?.why ?? "quoted",
      off: true,
      spans: [],
    }))
  }

  of(name: string, taskId: string, tabId: string): DocFollower | null {
    const mine = this.rows().filter((row) => row.name === name && isTab(row, taskId, tabId))
    const row = mine.find((each) => each.tabId === tabId) ?? mine[0]
    return row ? { why: row.why, on: !row.off, behind: row.spans.length > 0 } : null
  }

  moved(moves: ReadonlyMap<string, string>): void {
    const rows = this.rows()
    const arrived = rows.flatMap((row) => {
      const name = moves.get(row.name)
      return name === undefined ? [] : [{ ...row, name }]
    })
    if (arrived.length === 0) return
    const taken = (row: Follow) =>
      arrived.some((other) => other.name === row.name && other.taskId === row.taskId && other.tabId === row.tabId)
    this.save([...rows.filter((row) => !moves.has(row.name) && !taken(row)), ...arrived])
  }

  changed({ name, from, to, by, action }: DocChange): void {
    const rows = this.rows()
    let touched = false
    const next = rows.map((row): Follow => {
      if (row.name !== name) return row
      touched = true
      const own = by.kind === "session" && isTab(row, by.taskId, by.tabId)
      const known = to <= (row.since ?? 0)
      return { ...row, ...(own || row.off || known ? {} : { spans: joined(row.spans, { from, to }) }) }
    })
    const writes = by.kind === "session" && (action === "edited" || action === "created")
    if (writes && !next.some((row) => row.name === name && isTab(row, by.taskId, by.tabId))) {
      touched = true
      next.push({ name, taskId: by.taskId, tabId: by.tabId ?? null, why: "edited", since: to, spans: [] })
    }
    if (touched) this.save(next)
  }

  take(taskId: string, tabId: string, name?: string): DocNotice {
    const rows = this.rows()
    const mine = rows.filter(
      (row) => isTab(row, taskId, tabId) && row.spans.length > 0 && (name === undefined || row.name === name),
    )
    if (mine.length === 0) return { text: null, taken: [] }
    this.save(rows.map((row) => (mine.includes(row) ? { ...row, spans: [] } : row)))
    for (const { name, spans } of mine) this.history.told(name, spans.at(-1)?.to)
    const lines: string[] = []
    const until = performance.now() + this.budgetMs
    let more = mine.length
    for (const row of mine) {
      if (lines.length === MAX_DOCS) break
      const line = this.told(row, until)
      if (line) lines.push(line)
      more--
    }
    if (more > 0) lines.push(`- ${more} more documents in ${this.folder}`)
    return {
      text: lines.length > 0 ? [INTRO, ...lines].join("\n") : null,
      taken: mine.map((row) => ({ name: row.name, spans: row.spans })),
    }
  }

  giveBack(taskId: string, tabId: string, taken: DocNotice["taken"]): void {
    const back = new Map(taken.map((row) => [row.name, row.spans]))
    this.save(
      this.rows().map((row) => {
        const spans = back.get(row.name)
        if (!spans || row.off || !isTab(row, taskId, tabId)) return row
        return { ...row, spans: row.spans.reduce<readonly DocSpan[]>(joined, spans) }
      }),
    )
  }

  private told({ name, spans }: Follow, until: number): string | null {
    const path = join(this.folder, name)
    try {
      const { versions } = this.history.versions(name, spans.at(-1)?.to)
      const since = versions.filter((v) => spans.some(({ from, to }) => v.id > (from ?? 0) && v.id <= to))
      const by = listed(
        since.map((v) => authorOf(v.by)),
        3,
      )
      if (versions[0]?.action === "deleted") return `- ${path}: deleted by ${by}`
      const was = this.oldName(versions, spans, name)
      const sections: string[] = []
      let looked = true
      for (const { from, to } of spans) {
        looked = performance.now() < until
        if (!looked) break
        for (const { heading, kind } of this.history.sections(name, from, to))
          sections.push(
            `${heading === null ? "the opening" : quoted(heading)}${kind === "changed" ? "" : ` (${kind})`}`,
          )
      }
      if (looked && sections.length === 0 && !was) return null
      return `- ${path}: ${was ? `renamed from ${was}, ` : ""}changed by ${by}${looked && sections.length > 0 ? `. Sections: ${listed(sections, MAX_SECTIONS)}` : ""}`
    } catch (err) {
      logDaemonError("doc-follows", err)
      return `- ${path}: changed`
    }
  }

  private oldName(versions: readonly DocVersion[], spans: readonly DocSpan[], name: string): string | null {
    const from = spans[0]?.from
    const was = from ? versions.find((v) => v.id <= from)?.name : undefined
    return was && was !== name ? was : null
  }
}

export function followDocs(followsIn = (folder: string) => new DocFollows(folder)): () => void {
  const kept = (note: () => void) => {
    try {
      note()
    } catch (err) {
      logDaemonError("doc-follows", err)
    }
  }
  const deaf = [
    onDocChange((change) => kept(() => followsIn(change.folder).changed(change))),
    onDocMove((folder, moves) => kept(() => followsIn(folder).moved(moves))),
  ]
  return () => {
    for (const stop of deaf) stop()
  }
}
