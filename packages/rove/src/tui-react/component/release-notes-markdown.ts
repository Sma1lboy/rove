const INLINE_LINK = /\[([^\]]*)\]\([^)]*\)/g

export function releaseNotesMarkdown(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(INLINE_LINK, "$1").trim()
}
