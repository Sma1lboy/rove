export type ArtifactKind = "md" | "html" | "svg" | "image" | "pdf"

const BY_EXTENSION: Readonly<Record<string, ArtifactKind>> = {
  md: "md",
  markdown: "md",
  html: "html",
  htm: "html",
  svg: "svg",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  pdf: "pdf",
}

export function artifactKind(path: string): ArtifactKind | null {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot < 0 ? null : (BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null)
}

export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export const textOf = (base64: string): string => new TextDecoder().decode(bytesOf(base64))

export function blobType(kind: "svg" | "image" | "pdf", path: string): string {
  if (kind === "svg") return "image/svg+xml"
  if (kind === "pdf") return "application/pdf"
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase()
  return ext === "jpg" || ext === "jpeg"
    ? "image/jpeg"
    : ext === "gif"
      ? "image/gif"
      : ext === "webp"
        ? "image/webp"
        : "image/png"
}

export const HTML_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"

export function htmlDocument(source: string, mode?: "light" | "dark"): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${HTML_POLICY}">`
  const theme = mode ? `<style>:where(html,body){color-scheme:${mode};background:canvas;color:canvastext}</style>` : ""
  const head = `${meta}${theme}`
  const doctype = /^\s*<!doctype[^>]*>/i.exec(source)
  return doctype ? `${doctype[0]}${head}${source.slice(doctype[0].length)}` : `${head}${source}`
}

export const MAX_PAGE_IMAGES = 40
export const MAX_PAGE_IMAGE_BYTES = 20 * 1024 * 1024

const IMG_SRC = /(<img\b[^>]*?\ssrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>"'`=]+))/gi

export function resolveImageRef(pagePath: string, src: string): string | null {
  const ref = src.trim()
  if (!ref || /^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith("/") || ref.startsWith("\\")) return null
  let rel: string
  try {
    rel = decodeURIComponent(ref.replace(/[?#].*$/, ""))
  } catch {
    return null
  }
  const parts = pagePath.split("/").slice(0, -1)
  for (const seg of rel.split("/")) {
    if (seg === "" || seg === ".") continue
    if (seg !== "..") parts.push(seg)
    else if (parts.pop() === undefined) return null
  }
  const out = parts.join("/")
  const kind = artifactKind(out)
  return kind === "image" || kind === "svg" ? out : null
}

export function pageImageRefs(html: string, pagePath: string): ReadonlyMap<string, string> {
  const refs = new Map<string, string>()
  for (const m of html.matchAll(IMG_SRC)) {
    if (refs.size >= MAX_PAGE_IMAGES) break
    const src = m[2] ?? m[3] ?? m[4] ?? ""
    const rel = resolveImageRef(pagePath, src)
    if (rel !== null) refs.set(src, rel)
  }
  return refs
}

export function inlinePageImages(html: string, urls: ReadonlyMap<string, string>): string {
  if (urls.size === 0) return html
  return html.replace(IMG_SRC, (all, pre: string, dq?: string, sq?: string, bare?: string) => {
    const url = urls.get(dq ?? sq ?? bare ?? "")
    return url ? `${pre}"${url}"` : all
  })
}
