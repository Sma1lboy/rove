import type { BridgeClient } from "../bridge.ts"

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
}

function browserDeps(): VersionWatchDeps {
  let storage: Storage | null = null
  try {
    storage = window.sessionStorage
  } catch {}
  return { storage, reload: () => window.location.reload() }
}

export function watchBridgeVersion(client: BridgeClient, deps: VersionWatchDeps = browserDeps()): () => void {
  let served: string | null = null
  let reloadedFor: string | null = null
  const read = () => {
    try {
      return deps.storage?.getItem(RELOADED_FOR) ?? reloadedFor
    } catch {
      return reloadedFor
    }
  }
  return client.conn.subscribe(() => {
    const { state, hello } = client.conn.get()
    if (state !== "open" || !hello) return
    const action = versionAction(served, hello.roveVersion, read())
    if (action === "adopt") served = hello.roveVersion
    if (action !== "reload") return
    reloadedFor = hello.roveVersion
    try {
      deps.storage?.setItem(RELOADED_FOR, hello.roveVersion)
    } catch {}
    deps.reload()
  })
}

const CHUNK_RELOAD_AT = "rove-web.chunkReloadAt"
const CHUNK_RELOAD_GAP_MS = 10_000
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
