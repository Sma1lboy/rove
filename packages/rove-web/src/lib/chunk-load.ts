export const CHUNK_RELOAD_AT = "rove-web.chunkReloadAt"
const RELOADED_LATELY_MS = 300_000
const pending = new Promise<never>(() => {})

const FETCH_AGAIN_MS = 5_000
const failedPreloads = new Set<string>()

export function noteFailedPreloads(target: Pick<Window, "addEventListener"> = window): void {
  target.addEventListener(
    "error",
    ({ target: el }) => {
      if (el instanceof HTMLLinkElement && el.rel === "modulepreload") failedPreloads.add(el.href)
    },
    true,
  )
}

export async function reloadPage(reload: () => void = () => window.location.reload()): Promise<void> {
  const again = [...failedPreloads].map(async (href) => {
    const res = await fetch(href, { cache: "reload", signal: AbortSignal.timeout(FETCH_AGAIN_MS) })
    await res.arrayBuffer()
  })
  await Promise.allSettled(again)
  reload()
}

let outsideBuild = 0

export const loadingOutsideBuild = (): boolean => outsideBuild > 0

let ahead = 0
let wanted = 0

export const chunkWanted = (): boolean => wanted > 0 || ahead === 0

export async function requireChunk<T>(load: Promise<T | undefined>): Promise<T> {
  wanted++
  const mod = await load.catch((err: unknown) => {
    wanted--
    throw err
  })
  if (mod === undefined) return pending
  wanted--
  return mod
}

export async function loadAhead<T>(load: Promise<T | undefined>): Promise<T> {
  ahead++
  try {
    return (await load) ?? (await pending)
  } finally {
    ahead--
  }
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
