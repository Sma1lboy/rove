declare const __ROVE_WEB_BUILD__: string | undefined
export const ownBuild = typeof __ROVE_WEB_BUILD__ === "string" ? __ROVE_WEB_BUILD__ : null
export const chunkReloadAt = (build: string | null): string => `rove-web.chunkReloadAt.${build ?? "dev"}`
export const RELOADED_LATELY_MS = 300_000
const pending = new Promise<never>(() => {})

let outsideBuild = 0

export const loadingOutsideBuild = (): boolean => outsideBuild > 0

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
    return Date.now() - Number(sessionStorage.getItem(chunkReloadAt(ownBuild)) ?? 0) < RELOADED_LATELY_MS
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
