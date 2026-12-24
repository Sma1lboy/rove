export type MediaKind = "video" | "audio"
export type DrawnKind = "md" | "html" | "svg" | "image" | "pdf" | "mermaid"
export type DataKind = "table" | "json" | "notebook"
export type ArtifactKind = DrawnKind | DataKind | MediaKind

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
  csv: "table",
  tsv: "table",
  json: "json",
  jsonc: "json",
  jsonl: "json",
  ndjson: "json",
  geojson: "json",
  mmd: "mermaid",
  mermaid: "mermaid",
  ipynb: "notebook",
  mp4: "video",
  m4v: "video",
  mov: "video",
  webm: "video",
  mp3: "audio",
  m4a: "audio",
  aac: "audio",
  wav: "audio",
  ogg: "audio",
  oga: "audio",
  opus: "audio",
  flac: "audio",
}

export const isDataKind = (kind: ArtifactKind | null): kind is DataKind =>
  kind === "table" || kind === "json" || kind === "notebook"

export function artifactKind(path: string): ArtifactKind | null {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot < 0 ? null : (BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null)
}

export const isMedia = (kind: ArtifactKind | null): kind is MediaKind => kind === "video" || kind === "audio"

export function mediaKind(path: string): MediaKind | null {
  const kind = artifactKind(path)
  return isMedia(kind) ? kind : null
}

export function mediaUrlKind(href: string): MediaKind | null {
  if (!/^https:\/\//i.test(href) || !URL.canParse(href)) return null
  const { pathname } = new URL(href)
  return pathname.includes("/blob/") ? null : mediaKind(pathname)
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

export const HTML_POLICY = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline' data:"

const NO_DNS_HINTS = '<meta http-equiv="x-dns-prefetch-control" content="off">'

export function htmlDocument(source: string, mode?: "light" | "dark", policy?: string): string {
  const meta = policy ? `<meta http-equiv="Content-Security-Policy" content="${policy}">` : ""
  const theme = mode ? `<style>:where(html,body){color-scheme:${mode};background:canvas;color:canvastext}</style>` : ""
  const head = `${meta}${NO_DNS_HINTS}${theme}`
  const body = policy ? source.replace(/<(?=(?:link|iframe|frame|object|embed)(?![a-z0-9-]))/gi, "<rove-off-") : source
  const doctype = /^\s*<!doctype[^>]*>/i.exec(body)
  return doctype ? `${doctype[0]}${head}${body.slice(doctype[0].length)}` : `${head}${body}`
}
