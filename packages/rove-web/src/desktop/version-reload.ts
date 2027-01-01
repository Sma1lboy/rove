import type { BridgeClient } from "../bridge.ts"
import { CHUNK_RELOAD_AT, chunkWanted, loadingOutsideBuild, reloadPage } from "../lib/chunk-load.ts"
import { bridgeFetch } from "../relay/relay-transport.ts"

const RELOADED_FOR = "rove-web.reloadedFor"

export type VersionAction = "adopt" | "stay" | "reload"

export function versionAction(served: string | null, reported: string, reloadedFor: string | null): VersionAction {
  if (served === null) return "adopt"
  if (reported === served || reported === reloadedFor) return "stay"
  return "reload"
}

export interface VersionWatchDeps {
  readonly storage: Pick<Storage, "getItem" | "setItem"> | null
  readonly reload: () => void
  readonly reachable?: () => Promise<boolean>
  readonly safe?: () => boolean
  readonly build?: BuildWatch
}

export interface BuildWatch {
  readonly own: string
  readonly served: () => Promise<string | null>
  readonly safe: (hidden: boolean) => boolean
  readonly offer: (reload: () => void) => void
  readonly visibility: Pick<Document, "addEventListener" | "removeEventListener"> & { readonly hidden: boolean }
  readonly now?: () => number
}

declare const __ROVE_WEB_BUILD__: string | undefined
export const ownBuild = typeof __ROVE_WEB_BUILD__ === "string" ? __ROVE_WEB_BUILD__ : null
const RELOADED_FOR_BUILD = "rove-web.reloadedForBuild"
const BUILD_ID = /^[\w-]{1,64}$/

export function buildAction(own: string, served: string | null, reloadedFor: string | null): "stay" | "reload" {
  return served === null || served === own || served === reloadedFor ? "stay" : "reload"
}

export async function readServedBuild(fetchFile: (path: string) => Promise<Response>): Promise<string | null> {
  try {
    const res = await fetchFile("/build.json")
    if (!res.ok) return null
    const id: unknown = (await res.json())?.id
    return typeof id === "string" && BUILD_ID.test(id) ? id : null
  } catch {
    return null
  }
}

const holds = new Set<symbol>()

export function holdReload(): () => void {
  const key = Symbol()
  holds.add(key)
  return () => void holds.delete(key)
}

export function safeToReload(hidden: boolean, doc: Document = document): boolean {
  if (holds.size > 0) return false
  if (doc.querySelector('dialog[open], [role="dialog"], [role="alertdialog"]')) return false
  const el = doc.activeElement as HTMLElement | null
  return hidden || !el || !(el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

const PAGE_ANSWER_MS = 5_000

export const pageAnswers = (url: string, timeoutMs = PAGE_ANSWER_MS): Promise<boolean> =>
  fetch(url, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) }).then(
    (res) => res.status < 500,
    () => false,
  )

export function browserDeps(offer?: (reload: () => void) => void): VersionWatchDeps {
  let storage: Storage | null = null
  try {
    storage = window.sessionStorage
  } catch {}
  const reload = () => void reloadPage()
  const reachable = () => pageAnswers(window.location.href)
  const build: BuildWatch | undefined =
    ownBuild && offer
      ? {
          own: ownBuild,
          served: () => readServedBuild((path) => bridgeFetch(path, { cache: "no-store" })),
          safe: (hidden) => safeToReload(hidden),
          offer,
          visibility: document,
        }
      : undefined
  return { storage, reload, reachable, safe: () => safeToReload(document.hidden), ...(build ? { build } : {}) }
}

const BUILD_CHECK_GAP_MS = 10_000
const LOOK_MS = 100
const PRESS_MS = 1000
const rest = (ms: number) => new Promise((next) => setTimeout(next, ms))

async function untilSafe(deps: VersionWatchDeps, wanted: () => boolean, askAgainMs = 1000): Promise<void> {
  const mayReload = () => wanted() || deps.safe?.() !== false
  do {
    while (!mayReload()) await rest(LOOK_MS)
    for (let ms = 0; ms < PRESS_MS && !wanted(); ms += LOOK_MS) await rest(LOOK_MS)
    while (deps.reachable && !(await deps.reachable())) await rest(askAgainMs)
  } while (!mayReload())
}

export function watchBridgeVersion(client: BridgeClient, deps: VersionWatchDeps = browserDeps()): () => void {
  let served: string | null = null
  const reloadedFor: Record<string, string | null> = {}
  const read = (key: string) => {
    try {
      return deps.storage?.getItem(key) ?? reloadedFor[key] ?? null
    } catch {
      return reloadedFor[key] ?? null
    }
  }
  const reloadFor = (key: string, target: string) => {
    reloadedFor[key] = target
    try {
      deps.storage?.setItem(key, target)
    } catch {}
    deps.reload()
  }
  const build = deps.build
  const now = build?.now ?? Date.now
  const remember = (target: string) => {
    try {
      deps.storage?.setItem(RELOADED_FOR_BUILD, target)
      return deps.storage?.getItem(RELOADED_FOR_BUILD) === target
    } catch {
      return false
    }
  }
  let waiting: string | null = null
  let offered: string | null = null
  let checking = false
  let again = false
  let lastCheck = Number.NEGATIVE_INFINITY
  const settle = () => {
    if (!build || waiting === null) return
    const target = waiting
    if (build.safe(build.visibility.hidden) && remember(target)) {
      waiting = null
      deps.reload()
    } else if (offered !== target && !build.visibility.hidden) {
      offered = target
      build.offer(() => reloadFor(RELOADED_FOR_BUILD, target))
    }
  }
  const checkBuild = async (reconnected: boolean): Promise<void> => {
    if (!build) return
    if (checking) {
      again ||= reconnected
      return
    }
    if (!reconnected && now() - lastCheck < BUILD_CHECK_GAP_MS) return settle()
    checking = true
    lastCheck = now()
    try {
      const current = await build.served()
      waiting = buildAction(build.own, current, read(RELOADED_FOR_BUILD)) === "reload" ? current : null
    } finally {
      checking = false
    }
    if (again) {
      again = false
      return checkBuild(true)
    }
    settle()
  }
  let newer: string | null = null
  const reloadOnceSafe = async (version: string) => {
    const idle = newer === null
    newer = version
    if (!idle) return
    await untilSafe(deps, () => newer === null)
    const target = newer
    newer = null
    if (target !== null) reloadFor(RELOADED_FOR, target)
  }
  const stopConn = client.conn.subscribe(() => {
    const { state, hello } = client.conn.get()
    if (state !== "open" || !hello) return
    void checkBuild(true)
    const action = versionAction(served, hello.roveVersion, read(RELOADED_FOR))
    if (action === "adopt") served = hello.roveVersion
    if (action !== "reload") newer = null
    else if (deps.safe?.() === false) void reloadOnceSafe(hello.roveVersion)
    else reloadFor(RELOADED_FOR, hello.roveVersion)
  })
  if (!build) return stopConn
  const stopRefused = client.misunderstood?.subscribe(() => {
    offered = null
    settle()
  })
  const onVisibility = () => void checkBuild(false)
  build.visibility.addEventListener("visibilitychange", onVisibility)
  return () => {
    stopConn()
    stopRefused?.()
    build.visibility.removeEventListener("visibilitychange", onVisibility)
  }
}

const CHUNK_RELOAD_GAP_MS = 10_000
export function reloadOnStaleChunk(
  target: Pick<EventTarget, "addEventListener"> = window,
  deps: VersionWatchDeps = browserDeps(),
  now: () => number = Date.now,
  askAgainMs = 1000,
): void {
  let last = 0
  let reloadingAt: number | null = null
  let waiting = false
  let urgent = false
  const reload = () => {
    waiting = false
    last = reloadingAt = now()
    try {
      deps.storage?.setItem(CHUNK_RELOAD_AT, String(last))
    } catch {}
    deps.reload()
  }
  const wanted = () => urgent || chunkWanted()
  const mayReload = () => wanted() || deps.safe?.() !== false
  const reloadOnceReachable = async () => {
    waiting = true
    await untilSafe(deps, wanted, askAgainMs)
    reload()
  }
  target.addEventListener("vite:preloadError", (event) => {
    if (loadingOutsideBuild()) return
    const at = now()
    urgent ||= chunkWanted()
    if (waiting || (reloadingAt !== null && at - reloadingAt < CHUNK_RELOAD_GAP_MS)) {
      event.preventDefault()
      return
    }
    try {
      last = Number(deps.storage?.getItem(CHUNK_RELOAD_AT) ?? last)
    } catch {}
    if (at - last < CHUNK_RELOAD_GAP_MS) return
    event.preventDefault()
    if (deps.reachable || !mayReload()) void reloadOnceReachable()
    else reload()
  })
}
