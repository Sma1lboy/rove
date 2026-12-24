import { execHostForWorktreePath } from "../exec/resolve.ts"
import { READ_ONLY_GIT_ENV } from "../lib/node/process/git-env.ts"
import { recordSpawn } from "../lib/node/process/spawn-profile.ts"
import { ApiError } from "../lib/pure/api-error.ts"
import {
  SEARCH_LIMIT,
  SEARCH_QUERY_MAX,
  type SearchEnd,
  type SearchFile,
  type SearchHit,
  type SearchOptions,
  mergeSearchFiles,
} from "../lib/pure/files/text-search-result.ts"
import { largeFiles, leaveOut } from "./large-files.ts"

const PER_FILE = 100
const THREADS = 2
const TIMEOUT_MS = 30_000
const BATCH_MS = 80
const LINE_MAX = 300
const LINE_LEAD = 60
const LINE_HELD_MAX = 1024 * 1024
const LINE_KEPT = 64 * 1024
const ON = "\u001b[38;2;1;2;3m"
const OFF = "\u001b[m"
const PLAIN_SLOTS = ["filename", "lineNumber", "column", "separator", "selected", "context", "function"]
const COLOURS = [
  ...PLAIN_SLOTS.flatMap((slot) => ["-c", `color.grep.${slot}=`]),
  ...["match", "matchSelected", "matchContext"].flatMap((slot) => ["-c", `color.grep.${slot}=#010203`]),
]

type Syntax = "-F" | "-P" | "-E"

function grepArgs(opts: SearchOptions, syntax: Syntax, inRepo: boolean, skip: readonly string[]): string[] {
  return [
    "git",
    "-c",
    "core.quotePath=false",
    "-c",
    "grep.fullName=false",
    ...COLOURS,
    "grep",
    `--threads=${THREADS}`,
    ...(inRepo ? ["--untracked"] : ["--no-index", "--exclude-standard"]),
    "-I",
    "-n",
    "-z",
    "--column",
    "--color=always",
    syntax,
    ...(opts.matchCase ? [] : ["-i"]),
    ...(opts.wholeWord ? ["-w"] : []),
    "-e",
    opts.query,
    "--",
    ".",
    ...(inRepo ? [] : [":(exclude,glob)**/node_modules/**"]),
    ...skip,
  ]
}

function paintedLine(raw: string): Pick<SearchHit, "text" | "ranges"> {
  const parts = raw.replace(/\r$/, "").split(ON)
  let text = parts[0] ?? ""
  const ranges: [number, number][] = []
  for (const part of parts.slice(1)) {
    const end = part.indexOf(OFF)
    const matched = end < 0 ? part : part.slice(0, end)
    ranges.push([text.length, text.length + matched.length])
    text += matched + (end < 0 ? "" : part.slice(end + OFF.length))
  }
  if (text.length <= LINE_MAX) return { text, ranges }
  const from = Math.max(0, Math.min((ranges[0]?.[0] ?? 0) - LINE_LEAD, text.length - LINE_MAX))
  const to = from + LINE_MAX
  return {
    text: `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`,
    ranges: ranges
      .filter(([start]) => start < to)
      .map(([start, end]) => [start - from + (from > 0 ? 1 : 0), Math.min(end, to) - from + (from > 0 ? 1 : 0)]),
  }
}

function shortenOpenLine(buffer: string): string {
  if (buffer.length < LINE_HELD_MAX) return buffer
  const columnEnd = buffer.indexOf("\0", buffer.indexOf("\0", buffer.indexOf("\0") + 1) + 1)
  const text = buffer.slice(columnEnd + 1)
  const match = text.indexOf(ON)
  const kept = match < 0 ? text.slice(-LINE_KEPT) : text.slice(Math.max(0, match - LINE_LEAD - 1), match + LINE_KEPT)
  return buffer.slice(0, columnEnd + 1) + kept
}

export type OnBatch = (files: readonly SearchFile[]) => void | Promise<void>

class Collector {
  private buffer = ""
  private pending: { path: string; hits: SearchHit[]; more: number }[] = []
  private path: string | null = null
  private inFile = 0
  private sentAt = 0
  matches = 0
  files = 0
  kept = 0

  constructor(
    private readonly limit: number,
    private readonly onBatch: OnBatch,
    private readonly onFull: () => void,
  ) {}

  push(chunk: string): void | Promise<void> {
    this.buffer += chunk
    let at = 0
    while (this.kept < this.limit) {
      const pathEnd = this.buffer.indexOf("\0", at)
      const lineEnd = pathEnd < 0 ? -1 : this.buffer.indexOf("\0", pathEnd + 1)
      const columnEnd = lineEnd < 0 ? -1 : this.buffer.indexOf("\0", lineEnd + 1)
      const end = columnEnd < 0 ? -1 : this.buffer.indexOf("\n", columnEnd + 1)
      if (end < 0) break
      this.add(
        this.buffer.slice(at, pathEnd),
        Number(this.buffer.slice(pathEnd + 1, lineEnd)),
        this.buffer.slice(columnEnd + 1, end),
      )
      at = end + 1
    }
    if (this.kept >= this.limit) {
      this.buffer = ""
      this.onFull()
    } else this.buffer = shortenOpenLine(this.buffer.slice(at))
    if (Date.now() - this.sentAt >= BATCH_MS) return this.flush()
  }

  private add(path: string, line: number, raw: string): void {
    if (path !== this.path) {
      this.path = path
      this.inFile = 0
      this.files++
    }
    this.matches++
    let file = this.pending.at(-1)
    if (file?.path !== path) {
      file = { path, hits: [], more: 0 }
      this.pending.push(file)
    }
    if (++this.inFile > PER_FILE) {
      file.more++
      return
    }
    this.kept++
    file.hits.push({ line, ...paintedLine(raw) })
  }

  flush(): void | Promise<void> {
    if (this.pending.length === 0) return
    this.sentAt = Date.now()
    const files = this.pending.map(({ path, hits, more }) => ({ path, hits, ...(more > 0 ? { more } : {}) }))
    this.pending = []
    return this.onBatch(files)
  }
}

export async function searchText(
  worktreePath: string,
  opts: SearchOptions,
  onBatch: OnBatch,
  signal?: AbortSignal,
): Promise<SearchEnd> {
  if (opts.query.length === 0 || opts.query.length > SEARCH_QUERY_MAX || /[\n\r\0]/.test(opts.query))
    throw new ApiError(`the search text must be one line of 1 to ${SEARCH_QUERY_MAX} characters`, "BAD_PATTERN")
  const exec = execHostForWorktreePath(worktreePath)
  const cwd = opts.dir ?? worktreePath
  const utf8 = !exec.isRemote && process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8"
  const env = { ...READ_ONLY_GIT_ENV, LC_ALL: utf8 }
  const large = await largeFiles(exec, worktreePath, cwd, signal)
  const skip = leaveOut(large)
  const deadline = AbortSignal.timeout(TIMEOUT_MS)
  const attempt = async (syntax: Syntax, inRepo: boolean): Promise<SearchEnd> => {
    const full = new AbortController()
    const found = new Collector(opts.limit ?? SEARCH_LIMIT, onBatch, () => full.abort())
    const stops = [full.signal, deadline, ...(signal ? [signal] : [])]
    const argv = grepArgs(opts, syntax, inRepo, skip)
    const over = AbortSignal.any(stops)
    if (over.aborted) return { matches: 0, files: 0, ...(signal?.aborted ? { stopped: true } : { timedOut: true }) }
    recordSpawn("worktree.search", argv, cwd)
    const result = await exec.run(argv, {
      cwd,
      env,
      signal: over,
      onStdout: (chunk) => (over.aborted ? undefined : found.push(chunk)),
    })
    const done = { matches: found.matches, files: found.files }
    if (signal?.aborted) return { ...done, stopped: true }
    await found.flush()
    if (full.signal.aborted) return { ...done, truncated: true }
    if (deadline.aborted) return { ...done, timedOut: true }
    if (result.exitCode === 0 || result.exitCode === 1) return done
    const said = result.stderr.trim()
    if (inRepo && /not a git repository/i.test(said)) return attempt(syntax, false)
    if (syntax === "-P" && /Perl-compatible/i.test(said)) return attempt("-E", inRepo)
    if (opts.regex && /-e option|command line/.test(said))
      throw new ApiError(said.replace(/^fatal: (?:-e option|command line), '[\s\S]*': /, ""), "BAD_PATTERN")
    throw new ApiError(said || "git grep failed", "SEARCH_FAILED")
  }
  const end = await attempt(opts.regex ? "-P" : "-F", true)
  return large.length > 0 ? { ...end, tooLarge: large.length } : end
}

export async function searchTextOnce(
  worktreePath: string,
  opts: SearchOptions,
  signal?: AbortSignal,
): Promise<{ readonly found: readonly SearchFile[]; readonly end: SearchEnd }> {
  let found: readonly SearchFile[] = []
  const keep = (batch: readonly SearchFile[]) => {
    found = mergeSearchFiles(found, batch)
  }
  const end = await searchText(worktreePath, opts, keep, signal)
  return { found, end }
}
