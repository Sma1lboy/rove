const OPEN = "<oai-mem-citation>"
const CLOSE = "</oai-mem-citation>"
const PARTS = ["citation_entries", "rollout_ids", "thread_ids"]
const MAX_BLOCKS = 8

function isCitationBody(body: string, partial = false): boolean {
  let at = 0
  for (;;) {
    while (at < body.length && /\s/.test(body[at] as string)) at++
    if (at === body.length) return true
    const part = PARTS.find((name) => body.startsWith(`<${name}>`, at))
    if (!part) return partial && [CLOSE, ...PARTS.map((name) => `<${name}>`)].some((t) => t.startsWith(body.slice(at)))
    const close = body.indexOf(`</${part}>`, at)
    if (close < 0) return partial
    at = close + part.length + 3
  }
}

function inFence(text: string): boolean {
  let open = ""
  for (const line of text.split("\n")) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!fence?.[1]) continue
    if (!open) open = fence[1]
    else if (fence[1][0] === open[0] && fence[1].length >= open.length && !fence[2]?.trim()) open = ""
  }
  return open !== ""
}

function inCodeSpan(text: string): boolean {
  let open = 0
  for (const [run] of text.slice(text.lastIndexOf("\n") + 1).matchAll(/`+/g))
    open = !open ? run.length : run.length === open ? 0 : open
  return open !== 0
}

export function withoutMemoryCitations(text: string, streaming = false): string {
  let rest = text
  for (let n = 0; n < MAX_BLOCKS; n++) {
    const end = rest.trimEnd()
    let cut: number
    if (end.endsWith(CLOSE)) {
      cut = end.lastIndexOf(OPEN)
      if (cut < 0 || !isCitationBody(end.slice(cut + OPEN.length, -CLOSE.length))) break
    } else {
      if (!streaming) break
      cut = end.lastIndexOf(OPEN)
      if (cut < 0 || end.includes(CLOSE, cut) || !isCitationBody(end.slice(cut + OPEN.length), true)) {
        cut = end.lastIndexOf("<")
        const partial = end.slice(cut)
        if (!(partial.length > 1 && OPEN.startsWith(partial))) break
      }
      if (inCodeSpan(end.slice(0, cut))) break
    }
    if (inFence(end.slice(0, cut))) break
    rest = end.slice(0, cut)
  }
  return rest === text ? text : rest.trimEnd()
}
