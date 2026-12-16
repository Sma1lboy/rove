export interface ConnectorSent {
  readonly connector: "weixin" | "lark"
  readonly text: string
  readonly files?: readonly string[]
}

const ROVE_LINK = /\[([^\]\n]+)\]\(rove:\/\/[a-z]+\/[^\s)]+\)/g

export const plainRoveLinks = (text: string): string => text.replace(ROVE_LINK, "$1")

const LABEL = { weixin: "WeChat", lark: "Lark" } as const
const LINE = /^Sent to (WeChat|Lark): (\{.*\})$/m

export function sentLine(sent: ConnectorSent): string {
  const files = sent.files?.length ? { files: sent.files } : {}
  return `Sent to ${LABEL[sent.connector]}: ${JSON.stringify({ text: sent.text, ...files })}`
}

export function readSentLine(output: string): ConnectorSent | null {
  const m = output.match(LINE)
  if (!m) return null
  try {
    const body = JSON.parse(m[2] ?? "") as { text?: unknown; files?: unknown }
    const files = Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string") : []
    return {
      connector: m[1] === "Lark" ? "lark" : "weixin",
      text: typeof body.text === "string" ? body.text : "",
      ...(files.length > 0 ? { files } : {}),
    }
  } catch {
    return null
  }
}
