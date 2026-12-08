import { flag, heredoc } from "./rove-api-brief.ts"

export interface ConnectorReply {
  readonly connector: "weixin" | "lark"
  readonly text: string
}

const WEIXIN = /(?:^|[\s;&|(])(?:"?\$ROVE_BIN_PATH"?|(?:\S*\/)?rove(?:\.ts)?)\s+weixin\s+send\b([\s\S]*)$/
const LARK = /(?:^|[\s;&|(])(?:\S*\/)?lark-cli\s+im\s+\+messages-(?:reply|send)\b/
const QUOTED = /"((?:[^"\\]|\\.)*)"|'([^']*)'/
const OPTION = /--(?:attach|file|subject)(?:=|\s+)(?:"(?:[^"\\]|\\.)*"|'[^']*'|\S+)/g

const plain = (text: string): string =>
  text
    .replace(/\\n/g, "\n")
    .replace(/\\(["$`\\])/g, "$1")
    .trim()

export function connectorReply(input: unknown): ConnectorReply | null {
  const fields = input as { command?: unknown; cmd?: unknown } | null
  const command = typeof fields?.command === "string" ? fields.command : fields?.cmd
  if (typeof command !== "string") return null
  const body = heredoc(command)
  const weixin = command.match(WEIXIN)
  if (weixin) {
    const said = (weixin[1] ?? "").replace(OPTION, "").match(QUOTED)
    const text = body ?? said?.[1] ?? said?.[2]
    return text?.trim() ? { connector: "weixin", text: plain(text) } : null
  }
  if (!LARK.test(command)) return null
  const text = body ?? flag(command, "markdown") ?? flag(command, "text")
  return text?.trim() && !text.startsWith("$(") ? { connector: "lark", text: plain(text) } : null
}
