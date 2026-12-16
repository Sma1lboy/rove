import { t } from "../i18n/index.ts"

const CALL = /(?:^|[\s;&|(])(?:\S*\/)?rove(?:\.ts)?\s+api\s+([a-z][a-z-]*)/

export function flag(command: string, name: string): string | undefined {
  const m = command.match(new RegExp(`--${name}(?:=|\\s+)(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)'|([^\\s-]\\S*))`))
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined
}

export function heredoc(command: string): string | undefined {
  return command.match(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n([\s\S]*?)\n\s*\1\s*$/m)?.[2]
}

const base = (path: string): string => path.replace(/\/+$/, "").split("/").pop() ?? path

function key(verb: string, has: (name: string) => boolean, get: (name: string) => string | undefined): string | null {
  switch (verb) {
    case "panel-show": {
      const view = get("view")
      if (view === "browser") return get("url") ? "browserUrl" : "browser"
      if (view === "files") return get("path") ? "file" : "files"
      if (view === "diff") return "diff"
      return "panel"
    }
    case "send":
      return has("repo") ? "sendRepo" : has("task-id") ? "send" : "sendBack"
    case "add":
      return has("count") ? "addMany" : "add"
    case "get-task":
    case "read-output":
    case "collect":
      return verb
    case "context":
      return "list"
    case "update":
      return has("progress") ? "progress" : has("title") ? "rename" : null
    case "bot-create":
      return has("name") ? "botCreate" : null
    case "bots":
    case "delete":
    case "archive":
    case "land":
    case "notify":
    case "page-publish":
    case "gate-raise":
    case "list":
    case "viewers":
    case "report":
      return verb
    default:
      return null
  }
}

export function roveApiBrief(
  input: unknown,
  titleOf: (taskId: string) => string | undefined,
): { summary: string; full?: string; panel?: true; bot?: { name: string; id?: string } } | null {
  const command = (input as { command?: unknown } | null)?.command
  if (typeof command !== "string") return null
  const verb = command.match(CALL)?.[1]
  if (!verb) return null
  const get = (name: string): string | undefined => flag(command, name)
  const has = (name: string): boolean => new RegExp(`--${name}(?:[=\\s]|$)`).test(command)
  const which = key(verb, has, get)
  if (!which) return null
  const id = get("task-id")
  const vars = {
    who: (id && titleOf(id)) || t("rove.someone"),
    title: get("title") ?? "",
    question: get("question") ?? "",
    url: get("url") ?? "",
    path: get("path") ? base(get("path") as string) : "",
    repo: get("repo") ? base(get("repo") as string) : "",
    count: get("count") ?? "",
    progress: get("progress") ?? "",
    name: get("name") ?? "",
  }
  const text = get("prompt") ?? (verb === "send" || verb === "add" ? heredoc(command) : undefined)
  return {
    summary: t(`rove.${which}`, vars),
    ...(text ? { full: text.replace(/\\n/g, "\n") } : {}),
    ...(verb === "panel-show" ? { panel: true } : {}),
    ...(which === "botCreate" ? { bot: { name: vars.name, ...(get("id") ? { id: get("id") } : {}) } } : {}),
  }
}

const WROTE_CHARS = 4000
const OWN_FILE = /[\\/]bots[\\/][^\\/]+[\\/](SOUL|MEMORY)\.md$/

export function ownFileBrief(
  tool: { readonly name: string; readonly callId: string; readonly input?: unknown },
  running: boolean,
  failed = false,
): { name: string; summary: string; full?: string | undefined } | null {
  if (!/^(edit|write|multiedit)$/i.test(tool.name)) return null
  const input = tool.input as { file_path?: unknown; content?: unknown; new_string?: unknown; edits?: unknown } | null
  const file = typeof input?.file_path === "string" ? input.file_path.match(OWN_FILE)?.[1] : undefined
  if (!file) return null
  const which = file === "SOUL" ? "soul" : "memory"
  const name = t(`own.${which}`)
  if (failed) return { name, summary: t(`own.${which}Failed`), full: undefined }
  const pick = (tool.callId.charCodeAt(tool.callId.length - 1) || 0) % 2
  if (running) return { name, summary: t(`own.${which}Now${pick}`) }
  if (which === "memory") return { name, summary: t("own.memoryDone") }
  const whole = typeof input?.content === "string"
  const edits = Array.isArray(input?.edits)
    ? input.edits.map((edit) => (edit as { new_string?: unknown })?.new_string)
    : []
  const wrote = [input?.content, input?.new_string, ...edits]
    .filter((text) => typeof text === "string")
    .join("\n\n")
    .trim()
  if (!wrote) return { name, summary: t("own.soulChanged") }
  const full = [
    ...(whole ? [] : [t("own.soulPart")]),
    wrote.slice(0, WROTE_CHARS),
    ...(wrote.length > WROTE_CHARS ? [`…\n${t("own.soulClipped")}`] : []),
  ].join("\n\n")
  return { name, summary: t(whole ? "own.soulDone" : "own.soulChanged"), full }
}

export const wroteSoul = (
  tool: { readonly name: string; readonly callId: string; readonly input?: unknown },
  failed = false,
): boolean => typeof ownFileBrief(tool, false, failed)?.full === "string"

export function isRoveApiCommand(tool: string): boolean {
  return CALL.test(tool)
}

export function liveToolBrief(tool: string, titleOf: (taskId: string) => string | undefined): string | null {
  const rove = roveApiBrief({ command: tool }, titleOf)
  if (rove) return rove.summary
  const edit = tool.match(/^(edit|write|multiedit)\s+(.+)$/i)
  if (edit) {
    const own = ownFileBrief({ name: edit[1] as string, callId: tool, input: { file_path: edit[2]?.trim() } }, true)
    if (own) return own.summary
  }
  return null
}
