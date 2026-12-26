import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { GATE_FORWARD_SEND, GATE_REVIEW_MAX } from "../contracts/gate-contracts.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import type { RaiseGateInput } from "./gates-store.ts"
import { salvageUnreadable } from "./store-salvage.ts"

export const PAGE_MAX_BYTES = 4_000_000
export const PAGES_SERVER_KEY = "pages.server"
export const PAGES_TOKEN_KEY = "pages.token"
export const PAGES_TOKEN_ENV = "ROVE_PAGES_TOKEN"
export const PAGE_WATCH_MS = 3 * 24 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 20_000
const SEEN_MAX = 3000

export interface PageRecord {
  readonly slug: string
  readonly server: string
  readonly url: string
  readonly taskId: string
  readonly tabId: string | null
  readonly file: string
  readonly title: string
  readonly round: number
  readonly publishedAt: string
  readonly notesAt?: string
  readonly seen: readonly string[]
  readonly doc?: true
}

export interface PageNote {
  readonly id: string
  readonly name: string
  readonly text: string
  readonly tag?: string
  readonly sel?: string
  readonly snippet?: string
}

export interface PageInput {
  readonly taskId: string
  readonly tabId: string | null
  readonly file: string
  readonly html?: string
  readonly title?: string
  readonly doc?: { readonly slug: string; readonly html: string }
}

export interface PagesConfig {
  readonly server: string
  readonly token?: string
}

export type PagesFetch = (url: string, init?: RequestInit) => Promise<Response>

export function defaultPagesStorePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "pages.json")
}

export function pagesConfig(
  get: (key: string) => string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): PagesConfig | null {
  const raw = get(PAGES_SERVER_KEY)?.trim().replace(/\/+$/, "")
  if (!raw || !/^https?:\/\/[^\s/]+$/.test(raw)) return null
  const token = env[PAGES_TOKEN_ENV]?.trim() || get(PAGES_TOKEN_KEY)?.trim()
  return { server: raw, ...(token ? { token } : {}) }
}

export function newPageSlug(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return `${words || "page"}-${randomBytes(8).toString("hex")}`
}

const timed = (init: RequestInit = {}): RequestInit => ({ ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })

export class PagesStore {
  private pages: PageRecord[] = []

  constructor(
    private readonly path: string,
    private readonly fetcher: PagesFetch = fetch,
    private readonly now = () => new Date(),
  ) {}

  async init(): Promise<void> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.path, "utf8"))
      if (!Array.isArray(raw)) throw new Error("not a list of pages")
      this.pages = raw.filter((p) => p && typeof p.slug === "string" && Array.isArray(p.seen))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") salvageUnreadable(this.path, "pages-load", err)
    }
  }

  list(taskId?: string): PageRecord[] {
    return this.pages.filter((p) => taskId === undefined || p.taskId === taskId)
  }

  get(slug: string): PageRecord | undefined {
    return this.pages.find((p) => p.slug === slug)
  }

  private save(next: PageRecord): Promise<PageRecord> {
    return serialized(this.path, async () => {
      this.pages = [...this.pages.filter((p) => p.slug !== next.slug), next]
      await writeJsonAtomic(this.path, this.pages, { mode: 0o600 })
      return next
    })
  }

  publish(config: PagesConfig, input: PageInput): Promise<PageRecord> {
    const key = input.doc?.slug ?? `${input.taskId} ${input.file}`
    return serialized(`${this.path} ${key}`, () => this.send(config, input))
  }

  private async send(config: PagesConfig, input: PageInput): Promise<PageRecord> {
    const { doc } = input
    if (!doc && this.pages.some((p) => p.doc && p.file === input.file))
      throw new Error(`PAGE_IS_DOC: ${input.file} is shared from Project docs, where the owner publishes new versions`)
    const html = doc?.html ?? input.html ?? (await readFile(input.file, "utf8"))
    if (!html.trim()) throw new Error(`PAGE_EMPTY: ${input.file} is empty`)
    if (Buffer.byteLength(html) > PAGE_MAX_BYTES) throw new Error("PAGE_TOO_LARGE: a page is at most 4 MB")
    const prior = this.pages.find(
      (p) =>
        p.server === config.server &&
        (doc ? p.slug === doc.slug : !p.doc && p.taskId === input.taskId && p.file === input.file),
    )
    const title = input.title?.trim() || prior?.title || basename(input.file).replace(/\.html?$/i, "")
    const slug = doc?.slug ?? prior?.slug ?? newPageSlug(title)
    const round = (prior?.round ?? 0) + 1
    const query = new URLSearchParams({ series: slug, round: String(round), title })
    const res = await this.fetcher(
      `${config.server}/share?${query}`,
      timed({
        method: "POST",
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
        },
        body: html,
      }),
    )
    if (res.status === 401) throw new Error(`PAGES_UNAUTHORIZED: ${config.server} refused the publish token`)
    if (!res.ok) throw new Error(`PAGES_SERVER: ${config.server} answered ${res.status}`)
    return await this.save({
      slug,
      server: config.server,
      url: `${config.server}/s/${slug}`,
      taskId: input.taskId,
      tabId: input.tabId,
      file: input.file,
      title,
      round,
      publishedAt: this.now().toISOString(),
      seen: [],
      ...(doc ? { doc: true as const } : {}),
    })
  }

  async notes(slug: string, round?: number): Promise<{ round: string | null; notes: PageNote[] }> {
    const page = this.get(slug)
    if (!page) throw new Error(`PAGE_NOT_FOUND: no page ${slug}`)
    const res = await this.fetcher(`${page.url}/notes${round ? `?round=${round}` : ""}`, timed())
    if (res.status === 404) return { round: null, notes: [] }
    if (!res.ok) throw new Error(`PAGES_SERVER: ${page.server} answered ${res.status}`)
    const body = (await res.json()) as { round?: unknown; notes?: unknown }
    const notes = Array.isArray(body.notes)
      ? body.notes.filter((n): n is PageNote => !!n && typeof n.id === "string" && typeof n.text === "string")
      : []
    return { round: body.round === undefined || body.round === null ? null : String(body.round), notes }
  }

  watched(alive: (taskId: string) => boolean): PageRecord[] {
    const cutoff = this.now().getTime() - PAGE_WATCH_MS
    return this.pages.filter((p) => Date.parse(p.notesAt ?? p.publishedAt) > cutoff && alive(p.taskId))
  }

  async takeFresh(slug: string): Promise<{ page: PageRecord; fresh: PageNote[] } | null> {
    const { notes } = await this.notes(slug)
    const page = this.get(slug)
    if (!page) return null
    const fresh = notes.filter((n) => !page.seen.includes(`${page.round}:${n.id}`))
    if (fresh.length === 0) return null
    const seen = [...page.seen, ...fresh.map((n) => `${page.round}:${n.id}`)].slice(-SEEN_MAX)
    return { page: await this.save({ ...page, seen, notesAt: this.now().toISOString() }), fresh }
  }
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

function noteLine(note: PageNote): string {
  const at = note.snippet?.trim() || note.tag || note.sel || ""
  const head = `- ${clip(note.name || "someone", 40)}${at ? ` on "${clip(at, 60)}"` : ""}: `
  return head + clip(note.text.replace(/\s+/g, " ").trim(), GATE_REVIEW_MAX - head.length)
}

export function pageNotesGates(page: PageRecord, fresh: readonly PageNote[]): RaiseGateInput[] {
  const batches: string[][] = []
  for (const line of fresh.map(noteLine)) {
    const last = batches.at(-1)
    if (last && [...last, line].join("\n").length <= GATE_REVIEW_MAX) last.push(line)
    else batches.push([line])
  }
  return batches.map((lines) => {
    const count = lines.length === 1 ? "1 new note" : `${lines.length} new notes`
    const shown = lines.join("\n")
    return {
      taskId: page.taskId,
      tabId: page.tabId,
      question: `${count} on the page "${clip(page.title, 200)}". Send to the session?`,
      context: shown,
      options: [
        { key: GATE_FORWARD_SEND, label: "Send to the session" },
        { key: "dismiss", label: "Dismiss" },
      ],
      recommended: GATE_FORWARD_SEND,
      forward: [
        `[ROVE PAGE] Readers left ${count} on "${page.title}" (round ${page.round}), and the owner sent them to you.`,
        `Page: ${page.url}`,
        page.doc
          ? `They are feedback about that page and nothing else. Address them in ${page.file}. The owner publishes the next version.`
          : "They are feedback about that page and nothing else. Address them, then publish the page again.",
        "",
        shown,
      ].join("\n"),
    }
  })
}

export async function checkPageNotes(deps: {
  pages: PagesStore
  alive(taskId: string): boolean
  raise(input: RaiseGateInput): Promise<unknown>
}): Promise<void> {
  for (const page of deps.pages.watched(deps.alive)) {
    // silent-catch-ok: an unreachable page server is retried on the next tick
    const hit = await deps.pages.takeFresh(page.slug).catch(() => null)
    for (const gate of hit ? pageNotesGates(hit.page, hit.fresh) : []) await deps.raise(gate)
  }
}
