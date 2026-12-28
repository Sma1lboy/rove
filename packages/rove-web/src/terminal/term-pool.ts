import type { BridgeClient } from "../bridge.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import { finishSessionTerminal } from "../lib/perf-marks.ts"
import { TERM_BOX } from "../ui/shell/shell.ts"
import { type Notice, type TermHandle, streamKey } from "./term-contract.ts"
import { type TermEngine, activeTermEngine } from "./term-engine.ts"
import { notePainted } from "./term-painted.ts"
import type { MountOpts } from "./xterm/term-mount.ts"

const PARKED_MAX = 12
const LIVE_WEBGL_MAX = 4
const PARKED_IDLE_MS = 10 * 60_000
const SNAPSHOTS_MAX = 48
const LEAVING_MAX_MS = 3000
const ADOPT_WITHIN_MS = 100
const REST_AFTER_MS = 120_000

const always = () => true
let preloadedEngine: TermEngine | null = null

export function preloadTerminal(): void {
  const engine = activeTermEngine()
  if (preloadedEngine === engine) return
  preloadedEngine = engine
  const warm = () => {
    if (activeTermEngine() === "ghostty") {
      void requireChunk(import("./ghostty/term-mount-ghostty.ts"))
        .then((m) => m.preloadGhosttyRuntime())
        .catch(() => {})
    } else {
      void requireChunk(import("./xterm/term-mount.ts")).catch(() => {})
    }
  }
  if (typeof requestIdleCallback === "function") requestIdleCallback(warm, { timeout: 400 })
  else window.setTimeout(warm, 150)
}

export type TermBinding = Pick<
  MountOpts,
  "setNotice" | "onScrolled" | "onFocusChange" | "onExit" | "copyText" | "pasteImage"
>

interface Slot {
  binding: TermBinding | null
  shown: () => boolean
  notice: Notice
  scrolled: number
  parkedAt: number | null
}

interface Entry {
  readonly key: string
  readonly engine: TermEngine
  readonly engineProtocol?: string
  readonly handle: TermHandle
  readonly box: HTMLElement
  readonly slot: Slot
  resting: boolean
  leaving: number | null
  restTimer: number | null
  idleTimer: number | null
}

interface Pool {
  readonly entries: Map<string, Entry>
  readonly snapshots: Map<string, string>
  left: Entry | null
  trimScheduled: boolean
}

const pools = new WeakMap<BridgeClient, Pool>()
let parking: HTMLElement | null = null

function poolOf(client: BridgeClient): Pool {
  let pool = pools.get(client)
  if (!pool) {
    pool = { entries: new Map(), snapshots: new Map(), left: null, trimScheduled: false }
    pools.set(client, pool)
  }
  return pool
}

function parkingLot(): HTMLElement {
  if (!parking) {
    parking = document.createElement("div")
    parking.style.display = "none"
    document.body.append(parking)
  }
  return parking
}

function remember(pool: Pool, key: string, html: string): void {
  pool.snapshots.delete(key)
  pool.snapshots.set(key, html)
  for (const old of pool.snapshots.keys()) {
    if (pool.snapshots.size <= SNAPSHOTS_MAX) break
    pool.snapshots.delete(old)
  }
}

function clearParkTimers(entry: Entry): void {
  if (entry.restTimer !== null) {
    window.clearTimeout(entry.restTimer)
    entry.restTimer = null
  }
  if (entry.idleTimer !== null) {
    window.clearTimeout(entry.idleTimer)
    entry.idleTimer = null
  }
}

function drop(pool: Pool, entry: Entry, keepSnapshot: boolean): void {
  pool.entries.delete(entry.key)
  clearParkTimers(entry)
  if (entry.leaving !== null) window.clearTimeout(entry.leaving)
  entry.leaving = null
  if (keepSnapshot) remember(pool, entry.key, entry.handle.snapshot())
  else pool.snapshots.delete(entry.key)
  entry.handle.dispose()
  entry.box.remove()
}

function evict(pool: Pool): void {
  const parked = [...pool.entries.values()].filter((e) => e.slot.parkedAt !== null)
  parked.sort((a, b) => (a.slot.parkedAt ?? 0) - (b.slot.parkedAt ?? 0))
  for (const entry of parked.slice(0, Math.max(0, parked.length - PARKED_MAX))) drop(pool, entry, true)
}

export function liveHandle(client: BridgeClient, stream: string): TermHandle | null {
  return poolOf(client).entries.get(stream)?.handle ?? null
}

export interface Leased {
  readonly handle: TermHandle
  release(): void
}

export function hasParked(
  client: BridgeClient,
  taskId: string,
  tabId: string,
  leafId?: string,
  engine: TermEngine = activeTermEngine(),
): boolean {
  const entry = poolOf(client).entries.get(streamKey(taskId, tabId, leafId))
  return entry?.slot.parkedAt != null && entry.engine === engine
}

type LeaseOpts = Omit<MountOpts, keyof TermBinding | "el" | "snapshot" | "onPainted"> & {
  readonly host: HTMLElement
  readonly engine?: TermEngine
  readonly cancelled?: () => boolean
  readonly shown?: () => boolean
}

function wakeParked(pool: Pool, parked: Entry, o: LeaseOpts, binding: TermBinding): Leased {
  const { slot, handle, box } = parked
  slot.parkedAt = null
  slot.binding = binding
  slot.shown = o.shown ?? always
  parked.resting = false
  clearParkTimers(parked)
  if (parked.leaving !== null) {
    window.clearTimeout(parked.leaving)
    parked.leaving = null
    box.classList.remove("is-leaving")
  }
  pool.left = null
  settleLeaving(pool)
  o.host.append(box)
  handle.wake()
  binding.setNotice(slot.notice)
  binding.onScrolled(slot.scrolled)
  handle.term.refresh(0, handle.term.rows - 1)
  if (o.focusOnMount()) handle.term.focus()
  finishSessionTerminal(o.taskId, "pool-warm")
  return { handle, release: () => park(pool, parked) }
}

function buildMountOpts(
  pool: Pool,
  key: string,
  box: HTMLElement,
  snapshot: string | undefined,
  slot: Slot,
  o: LeaseOpts,
  getEntry: () => Entry | null,
): MountOpts {
  return {
    ...o,
    el: box,
    snapshot,
    onPainted: () => {
      notePainted(o.taskId)
      finishSessionTerminal(o.taskId, "cold")
      settleLeaving(pool)
    },
    setNotice: (notice) => {
      slot.notice = notice
      slot.binding?.setNotice(notice)
    },
    onScrolled: (lines) => {
      slot.scrolled = lines
      slot.binding?.onScrolled(lines)
    },
    onFocusChange: (focused) => slot.binding?.onFocusChange(focused),
    onExit: (code) => {
      const entry = getEntry()
      if (slot.binding) slot.binding.onExit(code)
      else if (entry && pool.entries.get(key) === entry) drop(pool, entry, false)
    },
    copyText: (text) => slot.binding?.copyText(text) ?? Promise.resolve(false),
    pasteImage: () => slot.binding?.pasteImage() ?? Promise.resolve(),
  }
}

export async function leaseTerminal(o: LeaseOpts, binding: TermBinding): Promise<Leased> {
  const pool = poolOf(o.client)
  const key = streamKey(o.taskId, o.tabId, o.leafId)
  const engine = o.engine ?? activeTermEngine()
  const existing = pool.entries.get(key)
  if (
    existing &&
    existing.slot.parkedAt !== null &&
    (existing.engine !== engine || existing.engineProtocol !== o.engineProtocol)
  ) {
    drop(pool, existing, false)
  }
  const parked = pool.entries.get(key)
  if (parked && parked.slot.parkedAt !== null) return wakeParked(pool, parked, o, binding)

  const box = document.createElement("div")
  box.className = TERM_BOX
  o.host.append(box)
  adoptLeft(pool, o.host)
  const pooled = !parked
  const slot: Slot = { binding, shown: o.shown ?? always, notice: { kind: "none" }, scrolled: 0, parkedAt: null }
  let entry: Entry | null = null
  const snapshot = pooled ? pool.snapshots.get(key) : undefined
  if (snapshot) pool.snapshots.delete(key)
  evict(pool)
  trimWarm(pool, 1)
  const mountOpts = buildMountOpts(pool, key, box, snapshot, slot, o, () => entry)
  let handle: TermHandle
  try {
    handle =
      engine === "ghostty"
        ? await (await requireChunk(import("./ghostty/term-mount-ghostty.ts"))).mountGhosttyTerminal(mountOpts)
        : (await requireChunk(import("./xterm/term-mount.ts"))).mountTerminal(mountOpts)
  } catch (err) {
    box.remove()
    if (!o.cancelled?.()) settleLeaving(pool)
    throw err
  }
  if (o.cancelled?.()) {
    handle.dispose()
    box.remove()
    return { handle, release: () => {} }
  }
  if (!pooled || pool.entries.has(key)) {
    return {
      handle,
      release: () => {
        handle.dispose()
        box.remove()
      },
    }
  }
  const leased: Entry = {
    key,
    engine,
    engineProtocol: o.engineProtocol,
    handle,
    box,
    slot,
    resting: false,
    leaving: null,
    restTimer: null,
    idleTimer: null,
  }
  entry = leased
  pool.entries.set(key, leased)
  return { handle, release: () => park(pool, leased) }
}

function park(pool: Pool, entry: Entry): void {
  const { slot } = entry
  if (pool.entries.get(entry.key) !== entry || slot.parkedAt !== null) return
  slot.binding?.onFocusChange(false)
  slot.binding = null
  entry.handle.term.blur()
  // A box moved away under a still pointer gets no mouseleave, so a link stays hovered.
  entry.box.dispatchEvent(new Event("mouseleave"))
  slot.parkedAt = performance.now()
  parkingLot().append(entry.box)
  pool.left = slot.shown() ? entry : null
  scheduleTrim(pool)
  entry.restTimer = window.setTimeout(() => {
    entry.restTimer = null
    rest(pool, entry)
  }, REST_AFTER_MS)
  entry.idleTimer = window.setTimeout(() => {
    entry.idleTimer = null
    if (pool.entries.get(entry.key) === entry && entry.slot.parkedAt !== null) drop(pool, entry, true)
  }, PARKED_IDLE_MS)
}

function scheduleTrim(pool: Pool): void {
  if (pool.trimScheduled) return
  pool.trimScheduled = true
  queueMicrotask(() => {
    pool.trimScheduled = false
    evict(pool)
    trimWarm(pool)
  })
}

function trimWarm(pool: Pool, reserve = 0): void {
  let live = reserve
  const candidates: Entry[] = []
  for (const entry of pool.entries.values()) {
    if (entry.resting) continue
    live++
    if (entry.slot.parkedAt !== null && entry.leaving === null) candidates.push(entry)
  }
  const excess = live - LIVE_WEBGL_MAX
  if (excess <= 0 || candidates.length === 0) return
  candidates.sort((a, b) => (a.slot.parkedAt ?? 0) - (b.slot.parkedAt ?? 0))
  for (const entry of candidates.slice(0, excess)) rest(pool, entry)
}

function rest(pool: Pool, entry: Entry): void {
  if (pool.entries.get(entry.key) !== entry || entry.slot.parkedAt === null || entry.leaving !== null || entry.resting)
    return
  entry.resting = true
  if (entry.restTimer !== null) {
    window.clearTimeout(entry.restTimer)
    entry.restTimer = null
  }
  entry.handle.rest()
}

function adoptLeft(pool: Pool, host: HTMLElement): void {
  const left = pool.left
  pool.left = null
  if (!left || left.slot.parkedAt === null || performance.now() - left.slot.parkedAt > ADOPT_WITHIN_MS) return
  if (pool.entries.get(left.key) !== left) return
  left.box.classList.add("is-leaving")
  host.append(left.box)
  left.leaving = window.setTimeout(() => settle(pool, left), LEAVING_MAX_MS)
}

function settle(pool: Pool, entry: Entry): void {
  if (entry.leaving === null) return
  window.clearTimeout(entry.leaving)
  entry.leaving = null
  entry.box.classList.remove("is-leaving")
  if (pool.entries.get(entry.key) === entry && entry.slot.parkedAt !== null) parkingLot().append(entry.box)
  trimWarm(pool)
}

function settleLeaving(pool: Pool): void {
  for (const entry of pool.entries.values()) settle(pool, entry)
}
