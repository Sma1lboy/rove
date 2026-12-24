const INLINE_LINK = /\[([^\]]*)\]\([^)]*\)/g
const TRAILING_PR_NUMBERS = /[ \t]*\((#\d+(?:,\s*#\d+)*)\)[ \t]*$/gm

export function releaseNotesMarkdown(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(INLINE_LINK, "$1").replace(TRAILING_PR_NUMBERS, " $1").trim()
}
