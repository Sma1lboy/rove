import type { BridgeClient } from "../bridge.ts"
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

export function browserDeps(offer?: (reload: () => void) => void): VersionWatchDeps {
  let storage: Storage | null = null
  try {
    storage = window.sessionStorage
  } catch {}
  const own = typeof __ROVE_WEB_BUILD__ === "string" ? __ROVE_WEB_BUILD__ : null
  const reload = () => window.location.reload()
  const build: BuildWatch | undefined =
    own && offer
      ? {
          own,
          served: () => readServedBuild((path) => bridgeFetch(path, { cache: "no-store" })),
          safe: (hidden) => safeToReload(hidden),
          offer,
          visibility: document,
        }
      : undefined
  return { storage, reload, ...(build ? { build } : {}) }
}

const BUILD_CHECK_GAP_MS = 10_000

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
  const stopConn = client.conn.subscribe(() => {
    const { state, hello } = client.conn.get()
    if (state !== "open" || !hello) return
    void checkBuild(true)
    const action = versionAction(served, hello.roveVersion, read(RELOADED_FOR))
    if (action === "adopt") served = hello.roveVersion
    if (action === "reload") reloadFor(RELOADED_FOR, hello.roveVersion)
  })
  if (!build) return stopConn
  const onVisibility = () => void checkBuild(false)
  build.visibility.addEventListener("visibilitychange", onVisibility)
  return () => {
    stopConn()
    build.visibility.removeEventListener("visibilitychange", onVisibility)
  }
}

const CHUNK_RELOAD_AT = "rove-web.chunkReloadAt"
const CHUNK_RELOAD_GAP_MS = 10_000
const RELOADED_LATELY_MS = 300_000
const pending = new Promise<never>(() => {})

let outsideBuild = 0

export function requireChunk<T>(load: Promise<T | undefined>): Promise<T> {
  return load.then((mod) => (mod === undefined ? pending : mod))
}

export async function importOutsideBuild(url: string): Promise<unknown> {
  outsideBuild++
  try {
    return await import(/* @vite-ignore */ url)
  } finally {
    outsideBuild--
  }
}

function reloadedLately(): boolean {
  try {
    return Date.now() - Number(sessionStorage.getItem(CHUNK_RELOAD_AT) ?? 0) < RELOADED_LATELY_MS
  } catch {
    return true
  }
}

export async function importLocaleAgain(lang: string, from = import.meta.url): Promise<unknown> {
  const res = await fetch(new URL(from.includes("/assets/") ? "../build.json" : "/build.json", from), {
    cache: "no-store",
  })
  const file: unknown = (await res.json())?.locales?.[lang]
  if (typeof file !== "string" || !/^assets\/[\w.-]+\.js$/.test(file)) throw new Error(`no ${lang} file in build.json`)
  return importOutsideBuild(new URL(`../${file}?again=${Date.now()}`, from).href)
}

export async function retryChunk<T>(load: (attempt: number) => Promise<T>, delays: readonly number[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const quiet = attempt > 0 || delays.length === 0 || reloadedLately()
    if (quiet) outsideBuild++
    try {
      return await load(attempt)
    } catch (err) {
      const wait = delays[attempt]
      if (wait === undefined) throw err
      await new Promise((resolve) => setTimeout(resolve, wait))
    } finally {
      if (quiet) outsideBuild--
    }
  }
}

export function reloadOnStaleChunk(
  target: Pick<EventTarget, "addEventListener"> = window,
  deps: VersionWatchDeps = browserDeps(),
  now: () => number = Date.now,
): void {
  let last = 0
  let reloadingAt: number | null = null
  target.addEventListener("vite:preloadError", (event) => {
    if (outsideBuild > 0) return
    const at = now()
    if (reloadingAt !== null && at - reloadingAt < CHUNK_RELOAD_GAP_MS) {
      event.preventDefault()
      return
    }
    try {
      last = Number(deps.storage?.getItem(CHUNK_RELOAD_AT) ?? last)
    } catch {}
    if (at - last < CHUNK_RELOAD_GAP_MS) return
    last = at
    reloadingAt = at
    try {
      deps.storage?.setItem(CHUNK_RELOAD_AT, String(last))
    } catch {}
    event.preventDefault()
    deps.reload()
  })
}
