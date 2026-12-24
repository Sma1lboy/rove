import { randomBytes, randomUUID } from "node:crypto"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import {
  SPACE_LIMITS,
  type SpaceActor,
  type SpaceChannels,
  SpaceError,
  type SpaceLink,
  type SpaceLinkOps,
  type SpaceLinkRole,
  type SpaceRequestName,
  type SpaceRequests,
  type SpaceRoomHello,
  type SpaceRoomOps,
  type SpaceRow,
  type SpaceWrite,
  checkSpaceWrites,
  spaceBytes,
  spaceErrorOf,
  spaceMay,
} from "@sma1lboy/rove-mod-sdk/contract"
import { BridgeError, optInt, str } from "../../transport/protocol.ts"
import { relayLink } from "../auth.ts"
import { readLinks, writeLinks } from "../link-file.ts"
import { type Room, type RoomHost, type RoomKey, type Visitor, newRoomKey, openRoom, roomHello } from "../room.ts"
import { GuestLimits, READ_BYTES_PER_MINUTE } from "./guest-limits.ts"
import { nameOf, returning, ticket } from "./guest-names.ts"
import { type GuestNews, newsFor, openedFor, runFor, signedFor } from "./guest-view.ts"
import { Backlog, LINK_UNREAD_BYTES, Receipts } from "./receipts.ts"

export const SPACE_TOKEN_PREFIX = "space-"
const FRAME_MAX = 4 * 1024 * 1024
const UNSENT_SPARE = 32 * 1024 * 1024
const SWEEP_MS = 60 * 60 * 1000
const MOST_READS = 2 * SPACE_LIMITS.pageFiles
const MOST_HELD = 1000
const OPENED_STEP_MS = 60 * 1000
const GUEST_OPS = ["space.open", "space.close", "space.file", "space.write", "space.run", "space.report"] as const

interface SavedLink extends RoomKey, SpaceLink {
  readonly secret: string
  readonly people: number
}

interface Person {
  readonly id: string
  readonly name: string
}

interface Seen {
  person?: Person
  open: boolean
  closes: number
  opening: number
  held: GuestNews[]
  reading: number
  turn: Promise<unknown>
  readonly receipts: Receipts
}

interface Live {
  saved: SavedLink
  readonly limits: GuestLimits
  readonly seen: Map<Visitor, Seen>
  readonly files: Map<string, Promise<SpaceRequests["space.file"]["out"]>>
  filesOf: number
  reads: Promise<unknown>
  reporting: boolean
  readonly unread: Backlog
  sessions: ReadonlySet<string>
  room?: Room
}

export type LiveLinks = SpaceRequests["space.links"]["in"]["links"]

export interface SpaceLinksDeps extends RoomHost {
  readonly path: string
  readonly roveVersion: string
  readonly daemon: Pick<DaemonRpcClient, "request">
  readonly tell: () => Promise<void>
  readonly now?: () => number
  readonly receiptMs?: number
  readonly log?: (line: string) => void
}

const isSaved = (raw: Record<string, unknown>): boolean =>
  ["id", "space", "code", "sha256", "secret"].every((key) => typeof raw[key] === "string" && raw[key] !== "") &&
  (raw.role === "view" || raw.role === "operate") &&
  typeof raw.createdAt === "number" &&
  (raw.openedAt === null || typeof raw.openedAt === "number") &&
  Number.isSafeInteger(raw.people)

const shown = ({ id, space, role, createdAt, openedAt }: SavedLink): SpaceLink => ({
  id,
  space,
  role,
  createdAt,
  openedAt,
})

const writeBytes = (write: SpaceWrite): number =>
  write.key.length + ("value" in write ? spaceBytes(write.value) : 0) + SPACE_LIMITS.writeOverheadBytes

export class SpaceLinks {
  private readonly links = new Map<string, Live>()
  private readonly now: () => number
  private readonly log: (line: string) => void
  private readonly sweeper: ReturnType<typeof setInterval>
  private turn: Promise<unknown> = Promise.resolve()
  private coming: SavedLink | undefined
  private unsaved = false
  private closed = false

  constructor(private readonly deps: SpaceLinksDeps) {
    this.now = deps.now ?? Date.now
    this.log = deps.log ?? console.error
    for (const saved of readLinks<SavedLink>(deps.path, isSaved)) if (!this.idle(saved)) this.add(saved)
    this.sweeper = setInterval(() => void this.sweep(), SWEEP_MS)
    this.sweeper.unref?.()
  }

  live(): LiveLinks {
    const { coming } = this
    const kept = coming ? this.savedBut(coming) : this.savedNow()
    return [...kept, ...(coming ? [coming] : [])].map(({ id, space, role }) => ({ id, space, role }))
  }

  connected(): void {
    this.hangUp()
    for (const live of this.links.values()) if (!live.room) this.open(live)
  }

  hangUp(): void {
    for (const { room } of this.links.values()) room?.hangUp()
  }

  hear(news: GuestNews): void {
    for (const live of this.links.values()) {
      if (news.channel === "space.sessions" && news.said.space === live.saved.space) this.sees(live, news.said.sessions)
      const push = newsFor(live.saved.space, news, live.sessions)
      if (!push) continue
      for (const [visitor, at] of live.seen) {
        if (at.opening > 0 && at.held.length >= MOST_HELD) visitor.sendAway()
        else if (at.opening > 0) at.held.push(news)
        else if (at.open) visitor.push(push.event, push.said)
      }
    }
  }

  async answer({ op, in: { space, role } }: Pick<SpaceChannels["space.ask"], "op" | "in">): Promise<unknown> {
    if (op === "space.links.list") return this.list(space)
    if (!role) throw new Error("role must be view | operate")
    return op === "space.share" ? this.share(space, role) : this.unshare(space, role)
  }

  list(space: string): SpaceLinkOps["space.links.list"]["out"] {
    return { links: [...this.links.values()].map(({ saved }) => shown(saved)).filter((link) => link.space === space) }
  }

  share(space: string, role: SpaceLinkRole): Promise<SpaceLinkOps["space.share"]["out"]> {
    return this.inTurn(async () => {
      const { spaces } = await this.ask("space.list", {})
      if (!spaces.some((info) => info.space === space))
        throw new SpaceError("SPACE_NOT_FOUND", `there is no space ${space}`)
      const { key, token } = newRoomKey(SPACE_TOKEN_PREFIX)
      const saved: SavedLink = {
        id: randomUUID(),
        space,
        role,
        createdAt: this.now(),
        openedAt: null,
        ...key,
        secret: randomBytes(32).toString("base64url"),
        people: 0,
      }
      this.coming = saved
      try {
        await this.deps.tell()
        if (this.closed) throw new Error("the web page is closing")
        this.write([...this.savedBut(saved), saved])
      } catch (err) {
        this.coming = undefined
        await this.say()
        throw err
      }
      this.coming = undefined
      this.drop(space, role)
      this.open(this.add(saved))
      return { link: shown(saved), url: relayLink({ server: this.deps.server(), code: saved.code, token }) }
    })
  }

  async unshare(space: string, role: SpaceLinkRole): Promise<SpaceLinkOps["space.unshare"]["out"]> {
    const now = this.stop(space, role)
    return this.inTurn(async () => {
      const later = this.stop(space, role)
      if (now || later) await this.say()
      if (this.unsaved) this.write()
      return { stopped: now || later }
    })
  }

  async sweep(): Promise<void> {
    let ended = false
    if (this.unsaved) this.keep()
    for (const live of [...this.links.values()]) {
      if (live.room?.visitors) this.opened(live)
      else if (this.idle(live.saved)) ended = this.drop(live.saved.space, live.saved.role) || ended
    }
    if (!ended) return
    this.keep()
    await this.inTurn(() => this.say())
  }

  close(): void {
    this.closed = true
    clearInterval(this.sweeper)
    for (const { room } of this.links.values()) room?.stop()
    this.links.clear()
  }

  private idle({ openedAt, createdAt }: SavedLink): boolean {
    return this.now() - (openedAt ?? createdAt) >= SPACE_LIMITS.linkIdleMs
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.turn.then(work)
    this.turn = done.catch(() => {})
    return done
  }

  private ask<Name extends SpaceRequestName>(
    name: Name,
    input: SpaceRequests[Name]["in"],
  ): Promise<SpaceRequests[Name]["out"]> {
    return this.deps.daemon.request(name, input)
  }

  private async say(): Promise<void> {
    try {
      await this.deps.tell()
    } catch (err) {
      this.log(`[rove-bridge] spaces: the daemon was not told which links are left: ${errorMessage(err)}`)
    }
  }

  private add(saved: SavedLink): Live {
    const live: Live = {
      saved,
      limits: new GuestLimits(this.now),
      seen: new Map(),
      files: new Map(),
      filesOf: 0,
      reads: Promise.resolve(),
      reporting: false,
      unread: new Backlog(LINK_UNREAD_BYTES),
      sessions: new Set(),
    }
    this.links.set(`${saved.role} ${saved.space}`, live)
    return live
  }

  private drop(space: string, role: SpaceLinkRole): boolean {
    const key = `${role} ${space}`
    this.links.get(key)?.room?.stop()
    return this.links.delete(key)
  }

  private stop(space: string, role: SpaceLinkRole): boolean {
    const stopped = this.drop(space, role)
    if (stopped) this.keep()
    return stopped
  }

  private savedNow(): SavedLink[] {
    return [...this.links.values()].map(({ saved }) => saved)
  }

  private savedBut({ space, role }: SavedLink): SavedLink[] {
    return this.savedNow().filter((link) => link.space !== space || link.role !== role)
  }

  private write(links = this.savedNow()): void {
    if (this.closed) return
    this.unsaved = true
    writeLinks(this.deps.path, links)
    this.unsaved = false
  }

  private keep(): void {
    try {
      this.write()
    } catch (err) {
      this.log(`[rove-bridge] spaces: the links could not be saved: ${errorMessage(err)}`)
    }
  }

  private opened(live: Live): void {
    const now = this.now()
    if (live.saved.openedAt !== null && now - live.saved.openedAt < OPENED_STEP_MS) return
    live.saved = { ...live.saved, openedAt: now }
    this.keep()
  }

  private open(live: Live): void {
    live.room = openRoom(this.deps, live.saved, {
      ops: new Set(["hello", "space.join", "space.got", ...GUEST_OPS]),
      frameMax: FRAME_MAX,
      unsentMax: READ_BYTES_PER_MINUTE + UNSENT_SPARE,
      admits: () => !this.idle(live.saved),
      answer: (visitor, op, args, id) =>
        this.serve(live, visitor, op, args, id).catch((err) => this.fail(live, op, err)),
    })
  }

  private sees(live: Live, sessions: readonly { readonly id: string }[]): void {
    live.sessions = new Set(sessions.map(({ id }) => id))
  }

  private fail(live: Live, op: string, err: unknown): never {
    if (err instanceof BridgeError) throw err
    const known = spaceErrorOf(err)
    if (known) {
      const { rows } = known.data as { rows?: readonly SpaceRow[] }
      if (!rows) throw new BridgeError(known.code, known.message, known.data)
      live.limits.wasRead(spaceBytes(rows))
      throw new BridgeError(known.code, known.message, { ...known.data, rows: signedFor(rows, live.sessions) })
    }
    this.log(`[rove-bridge] spaces: a guest's ${op} failed: ${errorMessage(err)}`)
    throw new BridgeError("INTERNAL", "this space cannot be reached right now")
  }

  private join(live: Live, seen: Seen, a: Readonly<Record<string, unknown>>): SpaceRoomOps["space.join"]["out"] {
    let number = seen.person?.id.split("#")[1] ?? returning(live.saved.secret, a.ticket)
    if (number === null) {
      live.limits.join()
      live.saved = { ...live.saved, people: live.saved.people + 1 }
      this.keep()
      number = String(live.saved.people)
    }
    seen.person = { id: `${live.saved.id}#${number}`, name: nameOf(a.name) }
    return { me: { ...seen.person, role: live.saved.role }, ticket: ticket(live.saved.secret, number) }
  }

  private seen(live: Live, visitor: Visitor): Seen {
    const known = live.seen.get(visitor)
    if (known) return known
    const receipts = new Receipts(live.unread, () => visitor.sendAway(), this.deps.receiptMs)
    const seen: Seen = { open: false, closes: 0, opening: 0, held: [], reading: 0, turn: Promise.resolve(), receipts }
    live.seen.set(visitor, seen)
    visitor.hold("seen", () => {
      live.seen.delete(visitor)
      receipts.close()
    })
    return seen
  }

  private async serve(
    live: Live,
    visitor: Visitor,
    op: string,
    a: Readonly<Record<string, unknown>>,
    request: number,
  ): Promise<unknown> {
    const { space, role, id } = live.saved
    const seen = this.seen(live, visitor)
    if (op === "hello") {
      const here: SpaceRoomHello = { space: { space, role } }
      return { ...roomHello(this.deps.roveVersion), name: "", ...here }
    }
    if (op === "space.got") {
      seen.receipts.got(optInt(a, "id", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) ?? Number.NaN)
      return {}
    }
    if (op === "space.join") return this.join(live, seen, a)
    if (!spaceMay(role, op as (typeof GUEST_OPS)[number]))
      throw new SpaceError("SPACE_FORBIDDEN", "this link can only look")
    if (a.space !== undefined && a.space !== space)
      throw new SpaceError("SPACE_FORBIDDEN", "this link is for another space")
    const actor: SpaceActor = { role, by: { kind: "guest", ...(seen.person ?? { id, name: "" }) } }
    switch (op as (typeof GUEST_OPS)[number]) {
      case "space.open":
        return this.look(live, visitor, request, actor, optInt(a, "since", 0, Number.MAX_SAFE_INTEGER))
      case "space.close":
        Object.assign(seen, { open: false, closes: seen.closes + 1, held: [] })
        return {}
      case "space.file": {
        const version = optInt(a, "version", 0, Number.MAX_SAFE_INTEGER) ?? 0
        return this.file(live, visitor, request, actor, version, str(a, "path"))
      }
      case "space.report": {
        const version = optInt(a, "version", 0, Number.MAX_SAFE_INTEGER) ?? 0
        if (a.ok === true || live.reporting) return {}
        live.reporting = true
        return this.ask("space.report", { space, actor, version, ok: false, errors: [] }).finally(() => {
          live.reporting = false
        })
      }
      case "space.write": {
        const person = this.personOf(seen)
        live.limits.mayRead()
        const writes = checkSpaceWrites(a.writes, actor)
        live.limits.change(
          person,
          writes.reduce((sum, write) => sum + writeBytes(write), 0),
        )
        return this.ask("space.write", { space, actor, writes })
      }
      case "space.run": {
        const person = this.personOf(seen)
        const params = typeof a.params === "object" && a.params !== null ? { ...a.params } : {}
        live.limits.change(person, spaceBytes(params))
        const reply = await this.ask("space.run", { space, actor, job: str(a, "job"), params })
        if (reply.state === "confirm") throw new SpaceError("SPACE_FORBIDDEN", "only the owner can confirm this")
        return { ...reply, run: runFor(reply.run, live.sessions) }
      }
    }
  }

  private personOf({ person }: Seen): string {
    if (!person) throw new SpaceError("SPACE_FORBIDDEN", "say who you are first")
    return person.id
  }

  private read<T>(
    live: Live,
    visitor: Visitor,
    request: number,
    sizeOf: (said: T) => number,
    work: () => Promise<T>,
  ): Promise<T> {
    const seen = this.seen(live, visitor)
    if (seen.reading >= MOST_READS) throw new SpaceError("SPACE_SLOW_DOWN", "too many reads at once", { retryMs: 1000 })
    seen.reading++
    const inLinkTurn = (): Promise<T> => {
      const done = live.reads.then(async () => {
        await live.unread.room()
        if (live.seen.get(visitor) !== seen) throw new SpaceError("SPACE_FORBIDDEN", "nobody is waiting for this")
        live.limits.mayRead()
        const said = await work()
        live.limits.wasRead(sizeOf(said))
        if (live.seen.get(visitor) === seen) seen.receipts.sent(request, sizeOf(said))
        return said
      })
      live.reads = done.catch(() => {})
      return done
    }
    const done = seen.turn.then(() => seen.receipts.room()).then(inLinkTurn)
    seen.turn = done.catch(() => {}).then(() => void seen.reading--)
    return done
  }

  private file(live: Live, visitor: Visitor, request: number, actor: SpaceActor, version: number, path: string) {
    return this.read(
      live,
      visitor,
      request,
      (said: SpaceRequests["space.file"]["out"]) => said.base64.length,
      () => {
        if (live.filesOf !== version) live.files.clear()
        live.filesOf = version
        const known = live.files.get(path)
        if (known) return known
        const file = this.ask("space.file", { space: live.saved.space, actor, version, path })
        live.files.set(path, file)
        file.catch(() => live.files.delete(path))
        return file
      },
    )
  }

  private async look(live: Live, visitor: Visitor, request: number, actor: SpaceActor, since: number | undefined) {
    const seen = this.seen(live, visitor)
    const { closes } = seen
    seen.opening++
    try {
      const { space } = live.saved
      const opened = await this.read(live, visitor, request, spaceBytes, () =>
        this.ask("space.open", { space, actor, ...(since === undefined ? {} : { since }) }),
      )
      if (seen.closes === closes) seen.open = true
      this.opened(live)
      this.sees(live, opened.sessions)
      return { ...openedFor(opened), me: { id: actor.by.id, name: actor.by.name, role: actor.role } }
    } finally {
      setTimeout(() => {
        if (--seen.opening > 0) return
        const held = seen.held.splice(0)
        if (!seen.open) return
        for (const news of held) {
          const push = newsFor(live.saved.space, news, live.sessions)
          if (push) visitor.push(push.event, push.said)
        }
      }, 0)
    }
  }
}
