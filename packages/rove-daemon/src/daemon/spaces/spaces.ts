import { readFileSync, realpathSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import {
  type SpaceActor,
  type SpaceDeclaration,
  SpaceError,
  type SpaceInfo,
  type SpaceRequests,
  type SpaceSession,
  type SpaceVersion,
} from "@sma1lboy/rove-mod-sdk/contract"
import { appendModLogRecord } from "../../mods/hook-run.ts"
import { modDataDir } from "../../mods/mod-paths.ts"
import { pathWithin } from "../../path-identity.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import type { GatePress } from "../contracts/gate-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized } from "../infra/json-file.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import type { GatesStore } from "../stores/gates-store.ts"
import { type Bridge, SpaceBridges } from "./bridges.ts"
import {
  type PageScan,
  dropVersionFolder,
  keepVersion,
  readPage,
  replacePage,
  scanPage,
  versionsToDrop,
} from "./page-folder.ts"
import { sessionsInScope } from "./session-view.ts"
import { type JobSpace, type Press, SpaceJobs, type SpaceWork, allowJob, jobViews } from "./space-jobs.ts"
import { SpaceStore, type VersionRecord, type Written } from "./space-store.ts"

const QUIET_MS = 500
const SESSIONS_MS = 300
const CHECK_MS = 20_000
const SVG_BYTES = 64 * 1024
const MOST_ERRORS = 20
const REST_PER_SCAN = 100
const RESTORE_TRIES = 2
const ERROR_CHARS = 500

export interface SpaceMod {
  readonly root: string
  readonly manifest: { readonly id: string; readonly spaces: readonly SpaceDeclaration[] }
}

interface LiveSpace {
  readonly space: string
  readonly mod: string
  readonly root: string
  readonly said: SpaceDeclaration
  readonly dir: string
  readonly icon: Pick<SpaceInfo, "icon">
  stamp?: string
  changedAt: number
  scanAfter: number
  due: boolean
  problem?: string
}

export interface SpacesOptions {
  readonly homeDir?: string
  readonly bus: Pick<DaemonEventBus, "publish" | "onPublish" | "latest">
  readonly tasks: () => readonly DaemonTask[]
  readonly gates?: Pick<GatesStore, "get" | "withdraw">
  readonly now?: () => number
  readonly checkMs?: number
}

type Loaded = { readonly ok: boolean; readonly errors: readonly string[] }

function iconOf(root: string, icon: string | undefined): Pick<SpaceInfo, "icon"> {
  if (icon === undefined) return {}
  if (!icon.endsWith(".svg")) return { icon: { name: icon } }
  try {
    const path = realpathSync(join(root, icon))
    const svg = pathWithin(realpathSync(root), path) ? readFileSync(path, "utf8") : ""
    return svg && svg.length <= SVG_BYTES ? { icon: { svg } } : {}
  } catch {
    return {}
  }
}

export class Spaces {
  readonly bridges: SpaceBridges
  private readonly jobs: SpaceJobs
  private live = new Map<string, LiveSpace>()
  private readonly stores = new Map<string, Promise<SpaceStore>>()
  private readonly checks = new Map<string, Set<(loaded: Loaded) => void>>()
  private readonly guestFailures = new Set<string>()
  private readonly sessionsSaid = new Map<string, string>()
  private readonly now: () => number
  private readonly off: () => void
  private sessionsTimer: ReturnType<typeof setTimeout> | undefined
  private telling: Promise<void> = Promise.resolve()
  private told = "[]"
  private closed = false

  constructor(private readonly opts: SpacesOptions) {
    this.now = opts.now ?? Date.now
    this.bridges = new SpaceBridges()
    this.jobs = new SpaceJobs({
      said: (space, run) => opts.bus.publish("space.runs", { space, run }),
      began: () => this.tellSessionsSoon(),
      now: this.now,
    })
    this.off = opts.bus.onPublish(({ channel }) => {
      if (channel !== "task.snapshot" && channel !== "row.status" && channel !== "gates") return
      this.tellSessionsSoon()
    })
  }

  private tellSessionsSoon(): void {
    if (this.live.size === 0 || this.sessionsTimer || this.closed) return
    this.sessionsTimer = setTimeout(() => {
      this.sessionsTimer = undefined
      void this.tellSessions().catch((err) => logDaemonError("space-sessions", err))
    }, SESSIONS_MS)
    this.sessionsTimer.unref?.()
  }

  sync(mods: readonly SpaceMod[]): void {
    const next = new Map<string, LiveSpace>()
    for (const { root, manifest } of mods) {
      for (const said of manifest.spaces) {
        const space = `${manifest.id}/${said.id}`
        const was = this.live.get(space)
        const same = was?.root === root && was.said.dir === said.dir
        next.set(space, {
          space,
          mod: manifest.id,
          root,
          said,
          dir: join(modDataDir(manifest.id, this.opts.homeDir), "spaces", said.id),
          icon: iconOf(root, said.icon),
          ...(same && was.stamp !== undefined ? { stamp: was.stamp } : {}),
          changedAt: same ? was.changedAt : this.now(),
          scanAfter: same ? was.scanAfter : 0,
          due: same ? was.due : true,
          ...(same && was.problem !== undefined ? { problem: was.problem } : {}),
        })
      }
    }
    this.live = next
    this.tell()
  }

  poll(): void {
    for (const live of this.live.values()) {
      const started = performance.now()
      if (started < live.scanAfter) continue
      const { stamp } = scanPage(live.root, live.said.dir)
      const done = performance.now()
      live.scanAfter = done + (done - started) * REST_PER_SCAN
      if (stamp !== live.stamp) {
        live.stamp = stamp
        live.changedAt = this.now()
        live.due = true
      } else if (live.due && this.now() - live.changedAt >= QUIET_MS) {
        live.due = false
        void this.save(live).catch((err) => {
          live.problem = "the page could not be read"
          logDaemonError("space-page", err)
          this.tell()
        })
      }
    }
  }

  private find(space: string): LiveSpace {
    const live = this.live.get(space)
    if (!live || this.closed) throw new SpaceError("SPACE_NOT_FOUND", `there is no space ${space}`)
    return live
  }

  private store(live: LiveSpace): Promise<SpaceStore> {
    let store = this.stores.get(live.dir)
    if (!store) {
      store = SpaceStore.open(live.dir, this.now).then((opened) => {
        this.jobs.recover({ ...live, store: opened }, this.gateStatus)
        return opened
      })
      this.stores.set(live.dir, store)
      store.catch(() => this.stores.delete(live.dir))
    }
    return store
  }

  private async at(space: string): Promise<{ live: LiveSpace; store: SpaceStore }> {
    const live = this.find(space)
    const store = await this.store(live)
    this.find(space)
    return { live, store }
  }

  private async infoOf(live: LiveSpace): Promise<SpaceInfo> {
    const { title, placement } = live.said
    const named = { space: live.space, title, ...live.icon, ...(placement ? { placement } : {}) }
    try {
      const store = await this.store(live)
      const versions = store.versions()
      return {
        ...named,
        version: versions[0]?.version ?? 0,
        good: versions.find((v) => v.good)?.version ?? 0,
        shared: store.shared,
        ...(live.problem === undefined ? {} : { error: live.problem }),
      }
    } catch (err) {
      logDaemonError("space-store", err)
      return { ...named, version: 0, good: 0, shared: true, error: "its data cannot be opened" }
    }
  }

  async list(): Promise<SpaceRequests["space.list"]["out"]> {
    const spaces = await Promise.all([...this.live.values()].map((live) => this.infoOf(live)))
    const { web, relay } = this.bridges
    return { spaces, ...(web === undefined ? {} : { web }), ...(relay === undefined ? {} : { relay }) }
  }

  private tell(): void {
    this.telling = this.telling
      .then(async () => {
        if (this.closed) return
        const { spaces } = await this.list()
        const text = JSON.stringify(spaces)
        if (this.closed || text === this.told) return
        this.told = text
        this.opts.bus.publish("spaces", { spaces })
      })
      .catch((err) => logDaemonError("spaces", err))
  }

  private readonly gateStatus = (id: string) => this.opts.gates?.get(id)?.status

  private get statuses() {
    return this.opts.bus.latest("row.status")?.tasks ?? {}
  }

  private sessionsOf({ said, store }: JobSpace): SpaceSession[] {
    return sessionsInScope(said.sessions, this.opts.tasks(), this.statuses, store.runs.sessions())
  }

  private async tellSessions(): Promise<void> {
    for (const live of this.live.values()) {
      const store = await this.store(live).catch(() => null)
      if (!store || this.closed) continue
      const at = { ...live, store }
      this.jobs.settle(at, this.opts.tasks(), this.statuses, this.gateStatus)
      const sessions = this.sessionsOf(at)
      const text = JSON.stringify(sessions)
      if (this.sessionsSaid.get(live.space) === text) continue
      this.sessionsSaid.set(live.space, text)
      this.opts.bus.publish("space.sessions", { space: live.space, sessions })
    }
  }

  private async save(live: LiveSpace): Promise<VersionRecord | undefined> {
    return (await serialized(live.dir, () => this.saveNow(live))).saved
  }

  private async saveNow(
    live: LiveSpace,
    { unfinished = false, good = false, data = false } = {},
  ): Promise<{ readonly saved: VersionRecord | undefined; readonly scan: PageScan }> {
    const store = await this.store(live)
    const scan = scanPage(live.root, live.said.dir)
    live.problem = scan.problem
    const newest = store.versions()[0]
    const savable = !scan.problem || (unfinished && !scan.unreadable && scan.files.length > 0)
    if (!savable) {
      this.tell()
      return { saved: newest, scan }
    }
    const page = await readPage(scan)
    let saved = newest
    const samePage = page.hash === newest?.hash
    if (!samePage || (data && newest.rev !== store.rev)) {
      const version = (newest?.version ?? 0) + 1
      await keepVersion(this.folderOf(live, version), page)
      saved = {
        version,
        at: this.now(),
        good: good || (samePage && newest.good),
        rev: store.rev,
        bytes: page.bytes,
        hash: page.hash,
        files: Object.fromEntries([...page.files].map(([path, body]) => [path, body.length])),
      }
      store.addVersion(saved)
      for (const old of versionsToDrop(store.versions(), this.now())) {
        store.dropVersion(old)
        await dropVersionFolder(this.folderOf(live, old))
      }
    }
    this.tell()
    return { saved, scan }
  }

  private folderOf(live: LiveSpace, version: number): string {
    return join(live.dir, "versions", String(version))
  }

  private changed(space: string, written: Written): Written {
    if (written.changes.length > 0) this.opts.bus.publish("space.data", { space, ...written })
    return written
  }

  async open(space: string, actor: SpaceActor, since?: number): Promise<SpaceRequests["space.open"]["out"]> {
    const { live, store } = await this.at(space)
    const { error, ...info } = await this.infoOf(live)
    const seen = actor.role === "owner" ? { ...info, ...(error ? { error } : {}) } : { ...info, version: info.good }
    return {
      info: seen,
      data: store.open(since),
      sessions: this.sessionsOf({ ...live, store }),
      runs: store.runs.recent(),
      jobs: jobViews({ ...live, store }),
    }
  }

  async file(space: string, actor: SpaceActor, version: number, path: string) {
    const { live, store } = await this.at(space)
    const kept = store.versions().find((v) => v.version === version)
    if (!kept || (actor.role !== "owner" && !kept.good))
      throw new SpaceError("SPACE_NO_VERSION", `version ${version} is not there`)
    if (!Object.hasOwn(kept.files, path)) throw new SpaceError("SPACE_NOT_FOUND", `the page has no file ${path}`)
    const body = await readFile(join(this.folderOf(live, version), path))
    return { size: body.length, base64: body.toString("base64") }
  }

  async write(space: string, actor: SpaceActor, writes: unknown): Promise<Written> {
    const { store } = await this.at(space)
    const wasShared = store.shared
    const written = this.changed(space, store.write(writes, actor))
    if (!wasShared && store.shared) this.tell()
    return written
  }

  async run(space: string, press: Press, work: SpaceWork): Promise<SpaceRequests["space.run"]["out"]> {
    const { live, store } = await this.at(space)
    const at = { ...live, store }
    const wasShared = store.shared
    const reply = await this.jobs.press(at, press, this.sessionsOf(at), work)
    if (!wasShared && store.shared) this.tell()
    return reply
  }

  async allow(space: string, job: string, allowed: boolean): Promise<SpaceRequests["space.allow"]["out"]> {
    const { live, store } = await this.at(space)
    return { jobs: allowJob({ ...live, store }, job, allowed) }
  }

  async decide({ space, run }: GatePress, approved: boolean, work: SpaceWork): Promise<boolean> {
    const { live, store } = await this.at(space)
    return this.jobs.decide({ ...live, store }, run, approved, work)
  }

  async report(space: string, actor: SpaceActor, version: number, loaded: Loaded): Promise<void> {
    const { live, store } = await this.at(space)
    if (!store.versions().some((v) => v.version === version)) return
    const from = `${space}#${version}`
    if (actor.role !== "owner") {
      if (loaded.ok || this.guestFailures.has(from)) return
      this.guestFailures.add(from)
      return this.logFailure(live, version, ["a guest's page failed to load"])
    }
    const errors = loaded.errors.slice(0, MOST_ERRORS).map((text) => text.slice(0, ERROR_CHARS))
    if (loaded.ok) {
      store.markGood(version)
      this.tell()
    } else this.logFailure(live, version, errors)
    for (const settle of this.checks.get(from) ?? []) settle({ ok: loaded.ok, errors })
  }

  private logFailure(live: LiveSpace, version: number, errors: readonly string[]): void {
    const stderr = errors.join("\n")
    appendModLogRecord(live.mod, this.opts.homeDir, {
      at: this.now(),
      kind: "space",
      label: `${live.said.id} v${version}`,
      exitCode: 1,
      stderr,
    })
  }

  async check(space: string): Promise<SpaceRequests["space.check"]["out"]> {
    const live = this.find(space)
    const version = (await this.save(live))?.version ?? 0
    if (live.problem !== undefined) return { version, clients: 0, ok: false, errors: [live.problem] }
    const nobody = { version, clients: 0, ok: false, errors: [] }
    if (this.bridges.web === undefined) return nobody
    const from = `${space}#${version}`
    const waiting = this.checks.get(from) ?? new Set()
    this.checks.set(from, waiting)
    return new Promise((resolve) => {
      const finish = (loaded: Loaded | null): void => {
        clearTimeout(timer)
        waiting.delete(finish)
        if (waiting.size === 0) this.checks.delete(from)
        resolve(loaded ? { version, clients: 1, ...loaded } : nobody)
      }
      const timer = setTimeout(() => finish(null), this.opts.checkMs ?? CHECK_MS)
      waiting.add(finish)
      this.opts.bus.publish("space.check", { space, version })
    })
  }

  async versions(space: string): Promise<readonly SpaceVersion[]> {
    const { store } = await this.at(space)
    const oldest = store.reachesBackTo
    return store.versions().map(({ version, at, good, rev }) => ({
      version,
      at,
      good,
      ...(rev >= oldest ? { rev } : {}),
    }))
  }

  async restore(space: string, actor: SpaceActor, version: number, data: boolean) {
    const { live, store } = await this.at(space)
    return serialized(live.dir, async () => {
      const kept = store.versions().find((v) => v.version === version)
      if (!kept) throw new SpaceError("SPACE_NO_VERSION", `version ${version} is not there`)
      if (data && kept.rev < store.reachesBackTo)
        throw new SpaceError("SPACE_NO_VERSION", "the data from then is gone; only the page can go back")
      const files = await this.filesOf(live, kept)
      let replaced = false
      for (let tries = 0; !replaced && tries < RESTORE_TRIES; tries++) {
        const { scan } = await this.saveNow(live, { unfinished: true, data })
        if (scan.unreadable) throw new Error(`${scan.problem}, so the page as it is now cannot be kept first`)
        replaced = await replacePage(files, scan, () => scanPage(live.root, live.said.dir))
      }
      if (!replaced)
        throw new Error("the page's files are still being changed; nothing was put back, try again shortly")
      const { rev } = data ? this.changed(space, store.goBackTo(kept.rev, actor.by)) : store
      const { saved } = await this.saveNow(live, { unfinished: true, good: kept.good })
      return { version: saved?.version ?? 0, rev }
    })
  }

  private async filesOf(live: LiveSpace, kept: VersionRecord): Promise<ReadonlyMap<string, Buffer>> {
    const files = new Map<string, Buffer>()
    for (const path of Object.keys(kept.files))
      files.set(path, await readFile(join(this.folderOf(live, kept.version), path)))
    return files
  }

  async links(
    { bridge, web, relay, sharing, links }: SpaceRequests["space.links"]["in"],
    connection: Pick<Bridge, "client" | "ask">,
    gone?: AbortSignal,
  ): Promise<void> {
    for (const link of links) {
      const live = this.live.get(link.space)
      if (!live || link.role !== "operate") continue
      try {
        ;(await this.store(live)).markShared()
      } catch (err) {
        logDaemonError("space-store", err)
      }
    }
    this.bridges.announce(bridge, { ...connection, web, relay, sharing, links }, gone)
    this.tell()
  }

  async clearShared(space: string, actor: SpaceActor, to: "before" | "empty"): Promise<{ rev: number }> {
    const { store } = await this.at(space)
    if (this.bridges.operated(space))
      throw new SpaceError("SPACE_LINK_OPEN", "stop the link that lets people change things first")
    const waiting = store.runs.unfinished().flatMap(({ run, gate }) => (run.state === "waiting" && gate ? [gate] : []))
    const { rev } = this.changed(space, store.clearShared(to, actor.by))
    for (const gate of waiting)
      await this.opts.gates?.withdraw(gate).catch((err) => logDaemonError("space-gate-withdraw", err))
    this.tell()
    return { rev }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.off()
    clearTimeout(this.sessionsTimer)
    this.bridges.close()
    for (const [dir, store] of this.stores)
      await serialized(dir, async () => (await store).close()).catch((err) => logDaemonError("space-store", err))
  }
}
