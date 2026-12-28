import {
  type SpaceActor,
  type SpaceChange,
  SpaceError,
  type SpaceErrorCode,
  type SpaceRow,
  type SpaceWrite,
  checkSpaceWrites,
  spaceBytes,
  spaceErrorOf,
} from "@sma1lboy/rove-mod-sdk/contract"
import type { BridgeClient } from "../bridge.ts"
import { createStore } from "../store.ts"
import { SPACE_WRITES, computer, disk, holding, ifClosed, keysWith, own, readKept } from "../unsent/pages.ts"

type Client = Pick<BridgeClient, "request" | "onOpen">

const AGAIN_MS = 3_000
const BATCH_KEYS = 100
const BATCH_BYTES = 256 * 1024
const FORGET_MS = 30 * 24 * 60 * 60_000
const WRITER: SpaceActor = { role: "owner", by: { kind: "owner", id: "", name: "" } }

interface Written {
  readonly rev: number
  readonly changes: readonly SpaceChange[]
}

interface OnDisk {
  readonly space: string
  readonly writes: readonly SpaceWrite[]
}

interface Group {
  readonly at: number
  readonly disk: string
  writes: readonly SpaceWrite[]
  stored: boolean
  refused?: SpaceErrorCode
  readonly left?: { readonly was: readonly string[] }
  readonly resolve: (written: Written) => void
  readonly reject: (err: unknown) => void
}

export interface Unsaved {
  readonly count: number
  readonly error: SpaceErrorCode | null
}

const NONE: Unsaved = { count: 0, error: null }
const plain = ({ ifRev: _, ...write }: SpaceWrite): SpaceWrite => write as SpaceWrite
export const spaceSaid = (err: unknown): SpaceError | null => {
  const { code, detail } = err as { code?: string; detail?: Record<string, unknown> }
  return spaceErrorOf({ data: { ...detail, code } })
}

let count = 0

export class KeptWrites {
  readonly unsaved = createStore<Unsaved>(NONE)
  private groups: Group[] = []
  private readonly saved = new Set<(written: Written) => void>()
  private sending = false
  private oneByOne = 0
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly client: Client,
    readonly space: string,
  ) {
    client.onOpen(() => {
      this.retryRefused()
      void this.send()
    })
  }

  onSaved(hear: (written: Written) => void): () => void {
    this.saved.add(hear)
    return () => void this.saved.delete(hear)
  }

  add(raw: unknown, revOf: (key: string) => number): Promise<Written> {
    const writes = checkSpaceWrites(raw, WRITER)
    if (writes.some((write) => write.ifRev !== undefined))
      throw new SpaceError("SPACE_BAD_WRITE", "keep and ifRev do not go together")
    this.forget(new Set(writes.map(({ key }) => key)))
    const based = writes.map((write) => ({ ...write, ifRev: revOf(write.key) }))
    return new Promise((resolve, reject) => {
      this.put({ at: Date.now(), writes: based, resolve, reject })
      void this.send()
    })
  }

  adopt(at: number, write: SpaceWrite, was: readonly string[]): void {
    if (this.groups.some(({ writes }) => writes.some(({ key }) => key === write.key))) return
    this.put({ at, writes: [write], left: { was }, resolve: () => {}, reject: () => {} })
  }

  over(rows: ReadonlyMap<string, SpaceRow>): SpaceRow[] {
    const seen = new Map(rows)
    for (const { at, writes } of this.groups)
      for (const write of writes) {
        const row = seen.get(write.key)
        if ("remove" in write) seen.delete(write.key)
        else seen.set(write.key, { by: WRITER.by, ...row, key: write.key, value: write.value, rev: row?.rev ?? 0, at })
      }
    return [...seen.values()]
  }

  start(): void {
    void this.send()
  }

  get atRisk(): boolean {
    return this.groups.some(({ stored }) => !stored)
  }

  private put(group: Omit<Group, "disk" | "stored">): void {
    const made: Group = { ...group, disk: `${SPACE_WRITES}${own}|${++count}`, stored: false }
    this.groups.push(made)
    this.store(made)
    this.tell()
  }

  private store(group: Group): void {
    if (!holding()) return
    const value: OnDisk = { space: this.space, writes: group.writes }
    try {
      disk()?.setItem(group.disk, JSON.stringify({ computer, at: group.at, value }))
      group.stored = true
    } catch {
      group.stored = false
    }
  }

  private drop(gone: readonly Group[]): void {
    this.groups = this.groups.filter((group) => !gone.includes(group))
    if (holding()) for (const group of gone) disk()?.removeItem(group.disk)
  }

  private change(group: Group, writes: readonly SpaceWrite[]): void {
    group.writes = writes
    if (writes.length === 0) this.drop([group])
    else this.store(group)
  }

  private forget(keys: ReadonlySet<string>): void {
    for (const group of [...this.groups]) {
      if (group.refused === undefined && !group.left) continue
      const rest = group.writes.filter(({ key }) => !keys.has(key))
      if (rest.length < group.writes.length) this.change(group, rest)
    }
  }

  private tell(): void {
    const keys = new Set(this.groups.flatMap(({ writes }) => writes.map(({ key }) => key)))
    const error = this.groups.find(({ refused }) => refused !== undefined)?.refused ?? null
    const was = this.unsaved.get()
    if (was.count !== keys.size || was.error !== error) this.unsaved.set({ count: keys.size, error })
  }

  private retryRefused(): void {
    for (const group of this.groups) group.refused = undefined
  }

  private next(): Group[] {
    const open = this.groups.filter(({ refused }) => refused === undefined)
    const [first] = open
    if (!first || first.left || this.oneByOne > 0) {
      this.oneByOne = Math.max(0, this.oneByOne - 1)
      return first ? [first] : []
    }
    const batch: Group[] = []
    const keys = new Set<string>()
    let bytes = 0
    for (const group of open) {
      for (const { key } of group.writes) keys.add(key)
      bytes += spaceBytes(group.writes)
      if (batch.length > 0 && (group.left || keys.size > BATCH_KEYS || bytes > BATCH_BYTES)) break
      batch.push(group)
    }
    return batch
  }

  private async send(): Promise<void> {
    if (this.sending) return
    this.sending = true
    clearTimeout(this.timer)
    try {
      for (let batch = this.next(); batch.length > 0; batch = this.next()) if (!(await this.sendOne(batch))) return
    } finally {
      this.sending = false
      this.tell()
    }
  }

  private async sendOne(batch: readonly Group[]): Promise<boolean> {
    const [first] = batch as [Group]
    const last = new Map(batch.flatMap(({ writes }) => writes.map((write) => [write.key, write] as const)))
    const writes = [...last.values()].map((write) => (first.left ? write : plain(write)))
    try {
      this.landed(batch, await this.client.request<Written>("space.write", { space: this.space, writes }))
    } catch (err) {
      const error = spaceSaid(err)
      if (!error || error.code === "SPACE_SLOW_DOWN") {
        this.timer = setTimeout(() => void this.send(), Number(error?.data.retryMs) || AGAIN_MS)
        return false
      }
      if (first.left && error.code === "SPACE_CONFLICT") this.settle(first, error)
      else if (batch.length > 1) this.oneByOne = batch.length
      else {
        first.refused = error.code
        first.reject(err)
      }
    }
    this.tell()
    return true
  }

  private landed(batch: readonly Group[], written: Written): void {
    this.drop(batch)
    const revs = new Map(written.changes.map(({ key, rev }) => [key, rev]))
    for (const group of this.groups)
      if (group.writes.some(({ key }) => revs.has(key)))
        this.change(
          group,
          group.writes.map((write) => ({ ...write, ifRev: revs.get(write.key) ?? write.ifRev })),
        )
    for (const hear of this.saved) hear(written)
    for (const group of batch) group.resolve(written)
    if (written.changes.some((change) => "removed" in change)) this.retryRefused()
  }

  private settle(group: Group, error: SpaceError): void {
    if (!this.groups.includes(group)) return
    const [write] = group.writes as [SpaceWrite]
    const row = (error.data.rows as readonly SpaceRow[] | undefined)?.[0]
    const ours = row && (row.at <= group.at || group.left?.was.includes(JSON.stringify(row.value)))
    if (ours) this.change(group, [{ ...write, ifRev: row.rev }])
    else this.drop([group])
  }
}

const all = new WeakMap<Client, Map<string, KeptWrites>>()

function keptBy(client: Client): Map<string, KeptWrites> {
  const known = all.get(client)
  if (known) return known
  const made = new Map<string, KeptWrites>()
  all.set(client, made)
  if (typeof window !== "undefined")
    window.addEventListener("beforeunload", (event) => {
      if ([...made.values()].some((kept) => kept.atRisk)) event.preventDefault()
    })
  return made
}

export function keptWrites(client: Client, space: string): KeptWrites {
  const known = keptBy(client)
  const kept = known.get(space) ?? new KeptWrites(client, space)
  known.set(space, kept)
  return kept
}

export async function claimSpaceWrites(client: Client): Promise<void> {
  const found: { readonly key: string; readonly at: number; readonly value: OnDisk }[] = []
  for (const key of keysWith(SPACE_WRITES)) {
    const page = key.slice(SPACE_WRITES.length, key.lastIndexOf("|"))
    if (page === own || readKept(key)?.computer !== computer) continue
    await ifClosed(page, () => {
      const kept = readKept<OnDisk>(key)
      if (kept && Date.now() - kept.at <= FORGET_MS) found.push({ key, ...kept })
      else disk()?.removeItem(key)
    }).catch(() => {})
  }
  const spaces = new Map<string, Map<string, { at: number; write: SpaceWrite; was: string[] }>>()
  for (const { at, value } of found.sort((a, b) => a.at - b.at)) {
    const keys = spaces.get(value.space) ?? new Map()
    spaces.set(value.space, keys)
    for (const write of value.writes) {
      const before = keys.get(write.key)
      const was = before && "value" in before.write ? [...before.was, JSON.stringify(before.write.value)] : []
      keys.set(write.key, { at, write, was })
    }
  }
  for (const [space, keys] of spaces) {
    const kept = keptWrites(client, space)
    for (const { at, write, was } of keys.values()) kept.adopt(at, write, was)
    kept.start()
  }
  for (const { key } of found) disk()?.removeItem(key)
}
