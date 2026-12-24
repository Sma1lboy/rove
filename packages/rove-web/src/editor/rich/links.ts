const SCHEME = /^([a-z][a-z0-9+.-]*):/i
const FILE_LINE = /^[\w-]+(?:\.[\w-]+)+:\d+(?::\d+)?$/
const SAFE = new Set(["http", "https", "mailto"])

export function safeHref(url: string | null | undefined): string | null {
  const clean = [...(url ?? "")].filter((char) => char > " " && char !== "\u007f").join("")
  if (!clean || /^(?:\\|\/[\\/])/.test(clean)) return null
  const scheme = FILE_LINE.test(clean) ? undefined : SCHEME.exec(clean)?.[1]?.toLowerCase()
  return !scheme || SAFE.has(scheme) ? (url ?? "").trim() : null
}

export const safeImage = (url: string): string | null =>
  /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(url) ? url : null

const NOT_A_PATH = /^(?:[#?~\\]|\/[\\/])/

export type OpenPath = (path: string) => (() => void) | null

export function linkedPath(url: string): string | null {
  if (!url || NOT_A_PATH.test(url) || (SCHEME.test(url) && !FILE_LINE.test(url))) return null
  const line = /#L\d+(?:-L?\d+)?$/.exec(url)?.[0] ?? ""
  try {
    return decodeURIComponent(url.replace(/[?#].*$/, "").replace(/%(?![\da-f]{2})/gi, "%25")) + line
  } catch {
    return ""
  }
}
