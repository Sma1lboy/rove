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
