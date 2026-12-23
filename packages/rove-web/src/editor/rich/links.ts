const SCHEME = /^([a-z][a-z0-9+.-]*):/i
const SAFE = new Set(["http", "https", "mailto"])

export function safeHref(url: string | null | undefined): string | null {
  const clean = [...(url ?? "")].filter((char) => char > " " && char !== "\u007f").join("")
  if (!clean || /^(?:\\|\/[\\/])/.test(clean)) return null
  const scheme = SCHEME.exec(clean)?.[1]?.toLowerCase()
  return !scheme || SAFE.has(scheme) ? (url ?? "").trim() : null
}

export const safeImage = (url: string): string | null =>
  /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(url) ? url : null
