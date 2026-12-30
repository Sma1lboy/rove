const LATE_MS = 4000
const FRESH_MS = 10_000
const MOST_CSS = 4_000_000

export const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
export const HATCH = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><pattern id="p" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#e4e4e4"/><path d="M-4 4 4-4M0 16 16 0M12 20 20 12" stroke="#a8a8a8" stroke-width="2"/></pattern><rect width="100%" height="100%" fill="url(#p)"/></svg>')}`

export interface Files {
  readonly data: (url: string) => Promise<string | null>
  readonly text: (url: string) => Promise<string | null>
}

const byPage = new WeakMap<Window, Files>()

export function filesOf(win: Window): Files {
  const files = byPage.get(win) ?? reader(win)
  byPage.set(win, files)
  return files
}

function reader(win: Window): Files {
  const Reader = (win as Window & typeof globalThis).FileReader
  const kept = new Map<string, { readonly got: Promise<string | null>; readonly since: number }>()
  const get = async (url: string): Promise<Response | null> => {
    const elsewhere = !url.startsWith("blob:") && new URL(url, win.document.baseURI).origin !== win.location.origin
    const tries: RequestInit[] = elsewhere
      ? [
          { mode: "cors", credentials: "omit" },
          { mode: "cors", credentials: "omit", cache: "reload" },
        ]
      : [{ cache: "force-cache" }]
    for (const init of tries) {
      const stop = new AbortController()
      const late = setTimeout(() => stop.abort(), LATE_MS)
      try {
        const res = await win.fetch(url, { ...init, signal: stop.signal })
        return new Response(res.ok ? await res.arrayBuffer() : null, { headers: res.headers })
      } catch {
      } finally {
        clearTimeout(late)
      }
    }
    return null
  }
  const read = async (url: string): Promise<string | null> => {
    const res = await get(url)
    if (!res) return null
    const bytes = await res.arrayBuffer()
    if (bytes.byteLength === 0) return BLANK
    const said = (res.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? ""
    const type = /^(image|font|application)\//.test(said)
      ? said
      : /\.svg(\?|#|$)/.test(url)
        ? "image/svg+xml"
        : "image/png"
    return new Promise((done) => {
      const reader = new Reader()
      reader.onload = () => done(String(reader.result))
      reader.onerror = () => done(null)
      reader.readAsDataURL(new Blob([bytes], { type }))
    })
  }
  const once = (key: string, load: () => Promise<string | null>) => {
    const had = kept.get(key)
    if (had && Date.now() - had.since < FRESH_MS) return had.got
    const got = load().catch(() => null)
    kept.set(key, { got, since: Date.now() })
    setTimeout(() => kept.get(key)?.got === got && kept.delete(key), FRESH_MS)
    return got
  }
  return {
    data: (url) => (url.startsWith("data:") ? Promise.resolve(url) : once(url, () => read(url))),
    text: (url) =>
      once(`text ${url}`, async () => {
        const text = await (await get(url))?.text()
        return text === undefined || text.length > MOST_CSS ? null : text
      }),
  }
}
