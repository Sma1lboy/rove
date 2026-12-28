import type {
  SpaceCatchUp,
  SpaceChange,
  SpaceChannels,
  SpaceJobView,
  SpaceMe,
  SpacePageEvent,
  SpaceReply,
  SpaceRow,
  SpaceRun,
  SpaceSession,
  SpaceTheme,
} from "@sma1lboy/rove-mod-sdk/contract"
import type { BridgeClient } from "../bridge.ts"
import { createStore } from "../store.ts"
import { type KeptWrites, keptWrites, spaceSaid } from "./kept-writes.ts"

type Client = Pick<BridgeClient, "request" | "on" | "onOpen">

interface Opened {
  readonly me?: SpaceMe
  readonly data: SpaceCatchUp
  readonly sessions: readonly SpaceSession[]
  readonly runs: readonly SpaceRun[]
  readonly jobs: readonly SpaceJobView[]
}

export interface PageHost {
  readonly session?: string
  readonly keys?: () => readonly string[]
  readonly key?: (chord: string) => void
  readonly theme: () => SpaceTheme
  readonly open: (target: string) => void
  readonly run: (job: string, params: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly loaded: () => void
  readonly typing: () => void
  readonly failed: (message: string) => void
}

export interface AttachedPage {
  release(): void
  stop(): void
}

interface Page {
  readonly port: MessagePort
  readonly host: PageHost
  started: boolean
  loaded: boolean
}

const OWNER: SpaceMe = { id: "", name: "", role: "owner" }
const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

function writesOf(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return []
  return raw.map((one: unknown) => {
    const { key, value, remove, ifRev } = fieldsOf(one)
    return { key, ...(remove === true ? { remove } : { value }), ...(ifRev === undefined ? {} : { ifRev }) }
  })
}

function webAddress(target: string): string | null {
  const url = URL.canParse(target) ? new URL(target) : null
  return url?.protocol === "https:" && !url.username && !url.password && url.href.length <= 2_000 ? url.href : null
}

function refusal(id: number, err: unknown): SpaceReply {
  const { code } = err as { code?: string }
  const message = err instanceof Error ? err.message : String(err)
  const known = spaceSaid(err)
  if (known) return { type: "reply", id, ok: false, code: known.code, message, data: known.data }
  return { type: "reply", id, ok: false, code: code === "NOT_CONNECTED" ? "OFFLINE" : "FAILED", message }
}

export class LiveSpace {
  readonly failed = createStore<string | null>(null)
  private readonly rows = new Map<string, SpaceRow>()
  private rev: number | null = null
  private me = OWNER
  readonly kept: KeptWrites
  readonly sessions = createStore<readonly SpaceSession[]>([])
  private runs: readonly SpaceRun[] = []
  jobs: readonly SpaceJobView[] = []
  private readonly pages = new Set<Page>()
  private early: { readonly rev: number; readonly changes: readonly SpaceChange[] }[] = []
  private opening = false
  private again = false
  private stopped = false
  private readonly offs: (() => void)[]

  constructor(
    private readonly client: Client,
    readonly space: string,
  ) {
    const mine = <Name extends "space.data" | "space.sessions" | "space.runs">(
      name: Name,
      hear: (said: SpaceChannels[Name]) => void,
    ) =>
      client.on(name, (data) => {
        const said = data as SpaceChannels[Name]
        if (said.space === space) hear(said)
      })
    this.kept = keptWrites(client, space)
    this.offs = [
      this.kept.onSaved((written) => this.hear(written)),
      mine("space.data", (said) => this.hear(said)),
      mine("space.sessions", ({ sessions }) => {
        this.sessions.set(sessions)
        this.tell({ type: "sessions", sessions })
      }),
      mine("space.runs", ({ run }) => {
        this.runs = [...this.runs.filter((one) => one.id !== run.id), run]
        this.tell({ type: "run", run })
      }),
      client.on("space.again", () => void this.open()),
      client.onOpen(() => void this.open()),
    ]
  }

  get opened(): boolean {
    return this.rev !== null
  }

  stop(): void {
    this.stopped = true
    for (const off of this.offs) off()
  }

  async open(): Promise<void> {
    if (this.stopped) return
    if (this.opening) {
      this.again = true
      return
    }
    this.opening = true
    try {
      const since = this.rev === null ? {} : { since: this.rev }
      this.take(await this.client.request<Opened>("space.open", { space: this.space, ...since }))
      this.failed.set(null)
    } catch (err) {
      if ((err as { code?: string }).code !== "NOT_CONNECTED") this.failed.set((err as Error).message)
      for (const page of this.pages) this.start(page)
    } finally {
      this.opening = false
    }
    const early = this.early
    this.early = []
    for (const said of early) this.hear(said)
    if (!this.again) return
    this.again = false
    await this.open()
  }

  private take({ me, data, sessions, runs, jobs }: Opened): void {
    this.me = me ?? OWNER
    this.sessions.set(sessions)
    this.runs = runs
    this.jobs = jobs
    if ("snapshot" in data) {
      this.rows.clear()
      for (const row of data.snapshot.rows) this.rows.set(row.key, row)
      this.tell({ type: "rows", rev: data.rev, rows: this.kept.over(this.rows) })
    } else this.apply(data.rev, data.changes)
    this.rev = data.rev
    this.tell({ type: "sessions", sessions })
    for (const run of runs) this.tell({ type: "run", run })
    for (const page of this.pages) this.start(page)
  }

  private hear(said: { readonly rev: number; readonly changes: readonly SpaceChange[] }): void {
    if (this.opening || this.rev === null) {
      this.early.push(said)
      return
    }
    const { rev } = this
    const fresh = said.changes.filter((change) => change.rev > rev)
    const first = fresh[0]
    if (!first) return
    if (first.rev !== rev + 1) {
      void this.open()
      return
    }
    this.apply(said.rev, fresh)
    this.rev = said.rev
  }

  private apply(rev: number, changes: readonly SpaceChange[]): void {
    if (changes.length === 0) return
    for (const change of changes)
      if ("removed" in change) this.rows.delete(change.key)
      else this.rows.set(change.key, change)
    this.tell({ type: "changes", rev, changes })
  }

  private tell(event: SpacePageEvent): void {
    for (const page of this.pages) if (page.started) page.port.postMessage(event)
  }

  private start(page: Page): void {
    if (page.started || this.rev === null) return
    page.started = true
    const { me, rev, runs, jobs } = this
    const event: SpacePageEvent = {
      type: "start",
      me,
      rev,
      rows: this.kept.over(this.rows),
      sessions: this.sessions.get(),
      runs,
      jobs,
      theme: page.host.theme(),
      session: page.host.session ?? null,
      keys: page.host.keys?.() ?? [],
    }
    page.port.postMessage(event)
    if (page.loaded) page.host.loaded()
  }

  retheme(): void {
    for (const page of this.pages)
      if (page.started) page.port.postMessage({ type: "theme", theme: page.host.theme() } satisfies SpacePageEvent)
  }

  attach(port: MessagePort, host: PageHost, held: boolean): AttachedPage {
    const page: Page = { port, host, started: false, loaded: false }
    let waiting: (() => void)[] | null = held ? [] : null
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
      const said = fieldsOf(data)
      if (said.type === "loaded") {
        page.loaded = true
        if (page.started) host.loaded()
        return
      }
      if (said.type === "typing") return host.typing()
      if (said.type === "key") return host.key?.(String(said.chord))
      if (said.type === "error") return host.failed(String(said.message).slice(0, 500))
      const { id } = said
      if (typeof id !== "number" || !Number.isSafeInteger(id)) return
      const act = () => void this.answer(page, id, said)
      if (waiting) waiting.push(act)
      else act()
    }
    this.pages.add(page)
    if (this.opened) void this.open()
    return {
      release: () => {
        const acts = waiting ?? []
        waiting = null
        for (const act of acts) act()
      },
      stop: () => {
        this.pages.delete(page)
        port.close()
      },
    }
  }

  private async answer(page: Page, id: number, said: Record<string, unknown>): Promise<void> {
    const reply = (message: SpaceReply) => page.port.postMessage(message)
    try {
      reply({ type: "reply", id, ok: true, result: await this.act(page, said) })
    } catch (err) {
      reply(refusal(id, err))
    }
  }

  private async act(page: Page, said: Record<string, unknown>): Promise<unknown> {
    if (said.type === "write") {
      if (said.keep === true) {
        const { changes } = await this.kept.add(writesOf(said.writes), (key) => this.rows.get(key)?.rev ?? 0)
        return { changes }
      }
      const written = await this.client.request<{ rev: number; changes: readonly SpaceChange[] }>("space.write", {
        space: this.space,
        writes: writesOf(said.writes),
      })
      this.hear(written)
      return { changes: written.changes }
    }
    if (said.type === "open") {
      const target = typeof said.target === "string" ? said.target : ""
      const place = this.sessions.get().some(({ id }) => id === target) ? target : webAddress(target)
      if (!place) throw new Error("open takes a session this space can see, or an https address")
      page.host.open(place)
      return undefined
    }
    if (said.type === "run") return page.host.run(String(said.job), fieldsOf(said.params))
    throw new Error("Rove does not know this request")
  }
}

const held = new WeakMap<Client, Map<string, { readonly live: LiveSpace; users: number }>>()

export function holdSpace(client: Client, space: string): { readonly live: LiveSpace; release(): void } {
  const all = held.get(client) ?? new Map()
  held.set(client, all)
  const entry = all.get(space) ?? { live: new LiveSpace(client, space), users: 0 }
  entry.users += 1
  all.set(space, entry)
  let mine = true
  return {
    live: entry.live,
    release() {
      if (!mine) return
      mine = false
      entry.users -= 1
      if (entry.users > 0) return
      all.delete(space)
      entry.live.stop()
      client.request("space.close", { space }).catch(() => {})
    },
  }
}
