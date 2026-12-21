import { type ConnectorSent, readSentLine } from "@sma1lboy/rove-core/lib/pure/connector-sent.ts"
import { flag, heredoc } from "../mods/rove-api-brief.ts"

export type ConnectorReply = ConnectorSent

export interface ConnectorCall {
  readonly connector: "weixin" | "lark"
  readonly literal: string | null
}

const WEIXIN = /(?:^|[\s;&|(])(?:"?\$ROVE_BIN_PATH"?|(?:\S*\/)?rove(?:\.ts)?)\s+weixin\s+send\b([\s\S]*)$/
const LARK = /(?:^|[\s;&|(])(?:\S*\/)?lark-cli\s+im\s+\+messages-(?:reply|send)\b/
const QUOTED = /"((?:[^"\\]|\\.)*)"|'([^']*)'/
const OPTION = /--(?:attach|file|subject)(?:=|\s+)(?:"(?:[^"\\]|\\.)*"|'[^']*'|\S+)/g
const EXPANDS = /(?:^|[^\\])(?:\$[({\w]|`)/
const QUOTED_HEREDOC = /<<-?\s*['"]\w+['"]/

const plain = (text: string): string =>
  text
    .replace(/\\n/g, "\n")
    .replace(/\\(["$`\\])/g, "$1")
    .trim()

function literalOf(command: string, quoted: string | undefined, single: boolean): string | null {
  const body = heredoc(command)
  if (body !== undefined) return QUOTED_HEREDOC.test(command) && body.trim() ? body.trim() : null
  if (!quoted?.trim() || (!single && EXPANDS.test(quoted))) return null
  return plain(quoted)
}

export function connectorCall(input: unknown): ConnectorCall | null {
  const fields = input as { command?: unknown; cmd?: unknown } | null
  const command = typeof fields?.command === "string" ? fields.command : fields?.cmd
  if (typeof command !== "string") return null
  const weixin = command.match(WEIXIN)
  if (weixin) {
    const said = (weixin[1] ?? "").replace(OPTION, "").match(QUOTED)
    return { connector: "weixin", literal: literalOf(command, said?.[1] ?? said?.[2], said?.[2] !== undefined) }
  }
  if (!LARK.test(command)) return null
  const text = flag(command, "markdown") ?? flag(command, "text")
  const fromFile = text === "-" || text?.startsWith("@")
  return { connector: "lark", literal: fromFile ? null : literalOf(command, text, false) }
}

export function connectorReply(call: ConnectorCall, output: string | undefined): ConnectorReply | null {
  if (output === undefined) return null
  const sent = readSentLine(output)
  if (sent) return sent
  const done = call.connector === "lark" || output.trim() === "Sent."
  return done && call.literal ? { connector: call.connector, text: call.literal } : null
}
