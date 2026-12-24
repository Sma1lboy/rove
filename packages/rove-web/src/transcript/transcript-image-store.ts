import { blobType, bytesOf } from "../artifacts/artifact.ts"
import { isFileError } from "../artifacts/read-failure.ts"
import { BridgeRequestError } from "../bridge.ts"

export type ImageState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly url: string }
  | { readonly kind: "failed"; readonly code?: string }

export interface ImageClient {
  request<T>(op: string, args?: Record<string, unknown>): Promise<T>
  onOpen?: (hook: () => void) => () => void
}

export interface ImageMetric {
  readonly distance: number
  readonly center: number
}

export interface ImageLoaderOptions {
  readonly maxCached?: number
  readonly maxVisible?: number
  readonly maxOffscreen?: number
  readonly createUrl?: (base64: string, type: string) => string
  readonly revokeUrl?: (url: string) => void
  readonly measure?: (el: Element) => ImageMetric
  readonly schedule?: (fn: () => void) => void
  readonly scheduleScroll?: (fn: () => void) => () => void
}

interface MountHandle {
  readonly getEl: () => Element | null
  scroller: EventTarget | null
  container: HTMLElement | null
}

export interface ImageRead {
  readonly op: "attachment.get" | "file.read"
  readonly args: Record<string, unknown>
}

export const attachmentRead = (path: string, taskId?: string): ImageRead => ({
  op: "attachment.get",
  args: { ...(taskId ? { taskId } : {}), path },
})

export const imageKey = (path: string, read?: ImageRead): string =>
  read?.args.taskId ? `${read.args.taskId}\0${read.args.path}` : path

interface Entry {
  readonly path: string
  read?: ImageRead
  state: ImageState
  version?: string
  stale?: boolean
  pins: number
  inFlight: boolean
  inFlightVisible: boolean
  priority: ImageMetric
  readonly listeners: Set<() => void>
  readonly mounts: Set<MountHandle>
}

const DEFAULT_MAX_CACHED = 128
const DEFAULT_MAX_VISIBLE = 4
const DEFAULT_MAX_OFFSCREEN = 2
const LOADING_STATE: ImageState = { kind: "loading" }
const FAR: ImageMetric = { distance: Number.POSITIVE_INFINITY, center: Number.POSITIVE_INFINITY }
const IMMEDIATE: ImageMetric = { distance: 0, center: 0 }

export function viewportDistance(
  itemTop: number,
  itemBottom: number,
  viewTop: number,
  viewBottom: number,
): ImageMetric {
  if (itemBottom > viewTop && itemTop < viewBottom) {
    const imgCenter = (itemTop + itemBottom) / 2
    const viewCenter = (viewTop + viewBottom) / 2
    return { distance: 0, center: Math.abs(imgCenter - viewCenter) }
  }
  const distance = itemBottom <= viewTop ? viewTop - itemBottom : itemTop - viewBottom
  return { distance, center: distance }
}

export function findScrollContainer(el: Element): HTMLElement | null {
  const thread = typeof el.closest === "function" ? el.closest<HTMLElement>('[data-tp-part="transcript-thread"]') : null
  if (thread) return thread
  if (typeof getComputedStyle !== "function") return null
  for (let cur = el.parentElement; cur; cur = cur.parentElement) {
    const overflow = getComputedStyle(cur).overflowY
    if (overflow === "auto" || overflow === "scroll" || overflow === "overlay") return cur
  }
  return null
}

export function measureElement(el: Element): ImageMetric {
  if (typeof el.getBoundingClientRect !== "function") return IMMEDIATE
  const container = findScrollContainer(el)
  let viewTop = 0
  let viewBottom = typeof window !== "undefined" ? window.innerHeight : 0
  if (container) {
    const box = container.getBoundingClientRect()
    viewTop = box.top
    viewBottom = box.bottom
  }
  if (viewBottom <= viewTop) return IMMEDIATE
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return FAR
  return viewportDistance(rect.top, rect.bottom, viewTop, viewBottom)
}

function defaultCreateUrl(base64: string, type: string): string {
  return URL.createObjectURL(new Blob([bytesOf(base64)], { type }))
}

function defaultRevokeUrl(url: string): void {
  URL.revokeObjectURL(url)
}

function defaultScheduleScroll(fn: () => void): () => void {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(fn)
    return () => cancelAnimationFrame(id)
  }
  const id = setTimeout(fn, 16)
  return () => clearTimeout(id)
}

function compareMetric(a: ImageMetric, b: ImageMetric): number {
  if (a.distance !== b.distance) return a.distance - b.distance
  return a.center - b.center
}

export class ImageLoader {
  private readonly entries = new Map<string, Entry>()
  private readonly scrollers = new Map<EventTarget, { count: number; off: () => void }>()
  private readonly maxCached: number
  private readonly maxVisible: number
  private readonly maxOffscreen: number
  private readonly createUrl: (base64: string, type: string) => string
  private readonly revokeUrl: (url: string) => void
  private readonly measure: (el: Element) => ImageMetric
  private readonly schedule: (fn: () => void) => void
  private readonly scheduleScroll: (fn: () => void) => () => void
  private readonly customMeasure: boolean
  private pumpQueued = false
  private cancelScrollFrame: (() => void) | null = null
  private offOpen: (() => void) | null = null

  constructor(
    private readonly client: ImageClient,
    options: ImageLoaderOptions = {},
  ) {
    this.maxCached = options.maxCached ?? DEFAULT_MAX_CACHED
    this.maxVisible = options.maxVisible ?? DEFAULT_MAX_VISIBLE
    this.maxOffscreen = options.maxOffscreen ?? DEFAULT_MAX_OFFSCREEN
    this.createUrl = options.createUrl ?? defaultCreateUrl
    this.revokeUrl = options.revokeUrl ?? defaultRevokeUrl
    this.measure = options.measure ?? measureElement
    this.customMeasure = options.measure !== undefined
    this.schedule = options.schedule ?? ((fn) => queueMicrotask(fn))
    this.scheduleScroll = options.scheduleScroll ?? defaultScheduleScroll
    if (client.onOpen) {
      this.offOpen = client.onOpen(() => this.retryDisconnected())
    }
  }

  snapshot(path: string): ImageState {
    const entry = this.entries.get(path)
    if (!entry) return LOADING_STATE
    if (entry.state.kind === "ready") this.touch(entry)
    return entry.state
  }

  subscribe(path: string, listener: () => void): () => void {
    const entry = this.ensure(path)
    entry.listeners.add(listener)
    return () => {
      entry.listeners.delete(listener)
      this.cleanupIfUnused(entry)
    }
  }

  retain(path: string): () => void {
    const entry = this.ensure(path)
    entry.pins++
    let released = false
    return () => {
      if (released) return
      released = true
      entry.pins = Math.max(0, entry.pins - 1)
      this.cleanupIfUnused(entry)
      this.evictIfNeeded()
    }
  }

  mount(path: string, getEl: () => Element | null, read?: ImageRead): () => void {
    const entry = this.ensure(path)
    entry.read ??= read
    const release = this.retain(path)
    const handle: MountHandle = { getEl, scroller: null, container: null }
    entry.mounts.add(handle)
    this.syncScroller(handle)
    if (entry.state.kind === "loading" && !entry.inFlight) this.requestPump()
    return () => {
      entry.mounts.delete(handle)
      this.detachScroller(handle)
      release()
    }
  }

  retry(path: string): void {
    const entry = this.entries.get(path)
    if (!entry || entry.state.kind !== "failed" || entry.inFlight) return
    entry.state = LOADING_STATE
    entry.priority = IMMEDIATE
    this.emit(entry)
    this.pump()
  }

  refresh(path: string): void {
    const entry = this.entries.get(path)
    if (!entry || (entry.state.kind === "loading" && !entry.inFlight)) return
    entry.stale = true
    this.requestPump()
  }

  markDecodeFailed(path: string, failedUrl: string): void {
    const entry = this.entries.get(path)
    if (!entry || entry.state.kind !== "ready" || entry.state.url !== failedUrl) return
    entry.state = { kind: "failed" }
    this.emit(entry)
    setTimeout(() => this.revokeUrl(failedUrl), 250)
  }

  reprioritize(): void {
    this.pump()
  }

  dispose(): void {
    this.offOpen?.()
    this.offOpen = null
    this.cancelScrollFrame?.()
    this.cancelScrollFrame = null
    for (const item of this.scrollers.values()) item.off()
    this.scrollers.clear()
    for (const entry of this.entries.values()) {
      if (entry.state.kind === "ready") this.revokeUrl(entry.state.url)
    }
    this.entries.clear()
  }

  private ensure(path: string): Entry {
    const existing = this.entries.get(path)
    if (existing) return existing
    const created: Entry = {
      path,
      state: LOADING_STATE,
      pins: 0,
      inFlight: false,
      inFlightVisible: false,
      priority: FAR,
      listeners: new Set(),
      mounts: new Set(),
    }
    this.entries.set(path, created)
    return created
  }

  private touch(entry: Entry): void {
    if (this.entries.get(entry.path) !== entry) return
    this.entries.delete(entry.path)
    this.entries.set(entry.path, entry)
  }

  private emit(entry: Entry): void {
    for (const listener of entry.listeners) listener()
  }

  private cleanupIfUnused(entry: Entry): void {
    if (entry.inFlight || entry.pins > 0 || entry.listeners.size > 0 || entry.mounts.size > 0) return
    if (entry.state.kind === "ready") return
    if (this.entries.get(entry.path) === entry) this.entries.delete(entry.path)
  }

  private evictIfNeeded(): void {
    let cached = 0
    for (const entry of this.entries.values()) {
      if (entry.state.kind === "ready") cached++
    }
    if (cached <= this.maxCached) return
    for (const entry of this.entries.values()) {
      if (cached <= this.maxCached) break
      if (entry.state.kind !== "ready" || entry.pins > 0 || entry.listeners.size > 0 || entry.mounts.size > 0) continue
      const url = entry.state.url
      this.entries.delete(entry.path)
      this.revokeUrl(url)
      cached--
    }
  }

  private syncScroller(handle: MountHandle): void {
    const el = handle.getEl()
    const container = el ? findScrollContainer(el) : null
    handle.container = container
    const target: EventTarget | null = el ? (container ?? (typeof window !== "undefined" ? window : null)) : null
    if (handle.scroller === target) return
    this.detachScroller(handle)
    if (!target || typeof target.addEventListener !== "function") return
    handle.scroller = target
    const existing = this.scrollers.get(target)
    if (existing) {
      existing.count++
      return
    }
    const onMove = () => this.requestScrollReprioritize()
    target.addEventListener("scroll", onMove, { passive: true })
    if (typeof window !== "undefined") {
      window.addEventListener("resize", onMove, { passive: true })
    }
    this.scrollers.set(target, {
      count: 1,
      off: () => {
        target.removeEventListener("scroll", onMove)
        if (typeof window !== "undefined") {
          window.removeEventListener("resize", onMove)
        }
      },
    })
  }

  private detachScroller(handle: MountHandle): void {
    const target = handle.scroller
    if (!target) return
    handle.scroller = null
    handle.container = null
    const existing = this.scrollers.get(target)
    if (!existing) return
    existing.count--
    if (existing.count <= 0) {
      existing.off()
      this.scrollers.delete(target)
    }
  }

  private requestScrollReprioritize(): void {
    if (this.cancelScrollFrame) return
    this.cancelScrollFrame = this.scheduleScroll(() => {
      this.cancelScrollFrame = null
      this.pump()
    })
  }

  private requestPump(): void {
    if (this.pumpQueued) return
    this.pumpQueued = true
    this.schedule(() => {
      this.pumpQueued = false
      this.pump()
    })
  }

  private retryDisconnected(): void {
    let changed = false
    for (const entry of this.entries.values()) {
      if (
        entry.mounts.size > 0 &&
        !entry.inFlight &&
        entry.state.kind === "failed" &&
        entry.state.code === "NOT_CONNECTED"
      ) {
        entry.state = LOADING_STATE
        this.emit(entry)
        changed = true
      }
    }
    if (changed) this.requestPump()
  }

  private measureHandle(handle: MountHandle, boxes: Map<Element, { top: number; bottom: number }>): ImageMetric {
    if (!handle.scroller || (handle.container && !handle.container.isConnected)) this.syncScroller(handle)
    const el = handle.getEl()
    if (!el) return IMMEDIATE
    if (this.customMeasure) return this.measure(el)
    if (typeof el.getBoundingClientRect !== "function") return IMMEDIATE
    const container = handle.container
    let viewTop = 0
    let viewBottom = typeof window !== "undefined" ? window.innerHeight : 0
    if (container) {
      let box = boxes.get(container)
      if (!box) {
        const rect = container.getBoundingClientRect()
        box = { top: rect.top, bottom: rect.bottom }
        boxes.set(container, box)
      }
      viewTop = box.top
      viewBottom = box.bottom
    }
    if (viewBottom <= viewTop) return IMMEDIATE
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) return FAR
    return viewportDistance(rect.top, rect.bottom, viewTop, viewBottom)
  }

  private measureEntry(entry: Entry, boxes: Map<Element, { top: number; bottom: number }>): ImageMetric {
    let best = FAR
    for (const handle of entry.mounts) {
      const metric = this.measureHandle(handle, boxes)
      if (compareMetric(metric, best) < 0) best = metric
    }
    return best
  }

  private pump(): void {
    let inFlightTotal = 0
    let inFlightVisible = 0
    const pending: Entry[] = []
    const boxes = new Map<Element, { top: number; bottom: number }>()
    for (const entry of this.entries.values()) {
      if (entry.inFlight) {
        inFlightTotal++
        entry.inFlightVisible = entry.mounts.size > 0 && this.measureEntry(entry, boxes).distance === 0
        if (entry.inFlightVisible) inFlightVisible++
        continue
      }
      if ((entry.state.kind !== "loading" && !entry.stale) || entry.mounts.size === 0) continue
      entry.priority = this.measureEntry(entry, boxes)
      pending.push(entry)
    }
    if (pending.length === 0) return
    pending.sort((a, b) => compareMetric(a.priority, b.priority))
    for (const entry of pending) {
      const visible = entry.priority.distance === 0
      if (visible) {
        if (inFlightTotal >= this.maxVisible) break
        inFlightTotal++
        inFlightVisible++
        this.startFetch(entry, true)
      } else {
        if (inFlightVisible > 0 || inFlightTotal >= this.maxOffscreen) break
        inFlightTotal++
        this.startFetch(entry, false)
      }
    }
  }

  private startFetch(entry: Entry, visible: boolean): void {
    entry.inFlight = true
    entry.inFlightVisible = visible
    entry.stale = false
    const read = entry.read ?? attachmentRead(entry.path)
    this.client.request<{ base64?: string; version?: string }>(read.op, read.args).then(
      (file) => {
        if (typeof file?.base64 !== "string" || file.base64.length === 0) {
          throw new Error("empty attachment")
        }
        const old = entry.state.kind === "ready" ? entry.state.url : null
        const same = old !== null && file.version !== undefined && file.version === entry.version
        const url = same
          ? old
          : this.createUrl(file.base64, blobType(/\.svg$/i.test(entry.path) ? "svg" : "image", entry.path))
        entry.inFlight = false
        entry.inFlightVisible = false
        entry.version = file.version
        if (!same) entry.state = { kind: "ready", url }
        this.touch(entry)
        if (!same) this.emit(entry)
        if (old !== null && !same) setTimeout(() => this.revokeUrl(old), 250)
        this.evictIfNeeded()
        this.pump()
      },
      (err) => {
        entry.inFlight = false
        entry.inFlightVisible = false
        const code = err instanceof BridgeRequestError ? err.code : undefined
        if (entry.state.kind !== "ready" || isFileError(err)) {
          if (entry.state.kind === "ready") this.revokeUrl(entry.state.url)
          entry.state = code ? { kind: "failed", code } : { kind: "failed" }
          this.emit(entry)
        }
        this.cleanupIfUnused(entry)
        this.pump()
      },
    )
  }
}

const loaders = new WeakMap<ImageClient, ImageLoader>()

export function imageLoaderFor(client: ImageClient): ImageLoader {
  let loader = loaders.get(client)
  if (!loader) {
    loader = new ImageLoader(client)
    loaders.set(client, loader)
  }
  return loader
}
