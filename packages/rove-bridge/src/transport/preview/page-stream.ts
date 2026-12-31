import { asksForPage } from "./preview-gate.ts"

export interface PageEdit {
  readonly script: string
  readonly change: (html: string) => string
}

const PREAMBLE =
  /^(?:\xEF\xBB\xBF)?(?:[\t\n\f\r ]|<!--[\s\S]*?-->|<\?[^>]*>|<!doctype[^>]*>|<html\b[^>]*>|<head\b[^>]*>)*/i
const DECLARED = /<meta\b[^>]*\bcharset[\t\n\f\r ]*=[\t\n\f\r ]*["']?([\w:.-]+)/i

function preambleOf(html: string): { readonly end: number; readonly whole: boolean; readonly over: boolean } {
  const [before = ""] = PREAMBLE.exec(html) ?? []
  const rest = html.slice(before.length)
  const unsure = html.length < 3 || rest === "" || rest.startsWith("<!--") || (rest[0] === "<" && !rest.includes(">"))
  return {
    end: before.length,
    whole: /<(?:!doctype|html|head)\b/i.test(before),
    over: !unsure || /<head\b/i.test(before),
  }
}

function safeEnd(html: string): number {
  const [open, shut] = [html.lastIndexOf("<"), html.lastIndexOf(">")]
  return open > shut ? open : Math.max(shut + 1, html.lastIndexOf(" "), html.lastIndexOf("\n"))
}

function wideCharset(type: string, first: Uint8Array): string | null {
  const [a, b] = first
  if (a === 0xff && b === 0xfe) return "utf-16le"
  if (a === 0xfe && b === 0xff) return "utf-16be"
  return /charset\s*=\s*["']?(utf-16(?:le|be)?)\b/i.exec(type)?.[1] ?? null
}

const inAscii = (script: string): string =>
  script.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)

export async function editPage(
  req: Request,
  body: ReadableStream<Uint8Array>,
  type: string,
  { script, change }: PageEdit,
): Promise<{ readonly body: ReadableStream<Uint8Array>; readonly type: string }> {
  const reader = body.getReader()
  let wide: TextDecoder | null | undefined
  let html = ""
  let ended = false
  const more = async () => {
    const { done, value } = await reader.read()
    ended = done
    if (!value) return
    if (wide === undefined) {
      const charset = wideCharset(type, value)
      wide = charset === null ? null : new TextDecoder(charset)
    }
    const bytes = wide
      ? Buffer.from(wide.decode(value, { stream: true }))
      : Buffer.from(value.buffer, value.byteOffset, value.byteLength)
    html += bytes.toString("latin1")
  }
  let start = preambleOf(html)
  while (!start.over && !ended) {
    await more()
    start = preambleOf(html)
  }
  const edits = asksForPage(req) || start.whole
  const declared = edits && !/charset/i.test(type) && !html.startsWith("\xEF\xBB\xBF") ? DECLARED.exec(html)?.[1] : null
  const charset = declared?.replace(/^utf-16.*/i, "utf-8")
  let ready = edits ? change(html.slice(0, start.end)) + inAscii(script) : ""
  if (edits) html = html.slice(start.end)
  const pull = async (to: ReadableStreamDefaultController<Uint8Array>) => {
    while (ready === "" && !(ended && html === "")) {
      const end = ended || !edits ? html.length : safeEnd(html)
      ready = edits ? change(html.slice(0, end)) : html.slice(0, end)
      html = html.slice(end)
      if (ready === "" && !ended) await more()
    }
    if (ready === "") return to.close()
    to.enqueue(Buffer.from(ready, "latin1"))
    ready = ""
  }
  return {
    body: new ReadableStream({ pull, cancel: (why) => reader.cancel(why) }),
    type: wide ? "text/html; charset=utf-8" : charset ? `${type}; charset=${charset}` : type,
  }
}
