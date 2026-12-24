const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|gif|webp)$/i
export const PDF_EXTENSION_REGEX = /\.pdf$/i

export function attachmentLabel(path: string, index: number): string {
  if (PDF_EXTENSION_REGEX.test(path)) return `pdf[${index}]`
  return IMAGE_EXTENSION_REGEX.test(path) ? `images[${index}]` : `files[${index}]`
}

const ATTACHMENT_LINE = /^(?:images|pdf|files)\[\d+\]: ((?:\/|[A-Za-z]:[\\/]).*)$/gm

export function withoutAttachmentLines(body: string): string {
  return body.replace(ATTACHMENT_LINE, "")
}

export function attachmentNames(body: string): string[] {
  return [...body.matchAll(ATTACHMENT_LINE)].map(([, path = ""]) =>
    path.replace(/^.*[\\/]/, "").replace(/^attach-\d{8}-[0-9a-f]{8}-/, ""),
  )
}

export function nextPlaceholderIndex(body: string): number {
  let max = -1
  for (const m of body.matchAll(/^(?:images|pdf|files)\[(\d+)\]:/gm)) {
    const n = Number.parseInt(m[1] as string, 10)
    if (n > max) max = n
  }
  return max + 1
}

export function withImagePlaceholders(body: string, paths: readonly string[]): string {
  let next = body.replace(/\s+$/, "")
  let index = nextPlaceholderIndex(body)
  for (const path of paths) {
    const line = `${attachmentLabel(path, index)}: ${path}`
    next = next.length > 0 ? `${next}\n${line}` : line
    index += 1
  }
  return next
}
