import { en as apiEn } from "../i18n/bots/commands-api.ts"
import { en as cliEn } from "../i18n/bots/commands-cli.ts"
import { t } from "../i18n/index.ts"

export function flag(command: string, name: string): string | undefined {
  const m = command.match(new RegExp(`--${name}(?:=|\\s+)(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)'|([^\\s-]\\S*))`))
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined
}

export function heredoc(command: string, at = 0): string | undefined {
  return [...command.matchAll(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n([\s\S]*?)\n\s*\1\s*$/gm)][at]?.[2]
}

const base = (path: string): string => path.replace(/\/+$/, "").split("/").pop() ?? path

const webHost = (url: string | undefined): string => {
  try {
    const parsed = new URL(url ?? "")
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.host : ""
  } catch {
    return ""
  }
}

const HEREDOC_BODY = /(<<-?\s*['"]?(\w+)['"]?[^\n]*)(?=\n)[\s\S]*?(?:\n\s*\2\s*(?=\n|$)|$)/g
const RUNNERS = new Set(["bun", "bunx", "node", "npx", "tsx", "deno"])
const PREFIXES = new Set(["env", "exec", "command", "time", "nohup", "do", "then", "else", "if", "!"])
const CHANGES =
  /^(?:send|dispatch|add|interrupt|delete|archive|unarchive|land|publish|resume-quota|workflow-run)$|-(?:start|stop|close|delete|answer|raise|create|resume|run-now)$/
const ROVE = /(?:^|\/)rove(?:\.(?:ts|js|mjs))?$/

const afterCd = (words: readonly string[]): string[][] =>
  words[0] === "cd" && /^[^-<>&\d]/.test(words[2] ?? "") ? [words.slice(0, 2), words.slice(2)] : [[...words]]

const DECLARES = /^(?:export|local|declare|typeset|readonly)$/
const SESSION_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/

function withValues(segments: readonly string[][]): string[][] {
  const values = new Map<string, string>()
  const filled = (word: string) =>
    word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (whole, braced, bare) => values.get(braced ?? bare) ?? whole)
  return segments.map((words) => {
    for (const word of DECLARES.test(words[0] ?? "") ? words.slice(1) : words) {
      const set = word.match(/^(\w+)=(.*)$/)
      if (!set) break
      values.set(set[1] as string, filled(set[2] as string))
    }
    const now = words.map(filled)
    const [first, name = "", , ...given] = now
    if (first === "for")
      given.length === 1 || given.every((word) => SESSION_ID.test(word))
        ? values.set(name, given.join(" "))
        : values.delete(name)
    return now
  })
}

export function commandSegments(command: string): string[][] {
  const text = command.replace(HEREDOC_BODY, "$1")
  const out: string[][] = []
  let words: string[] = []
  let word: string | null = null
  let quote: string | null = null
  const end = () => {
    if (word !== null) words.push(word)
    word = null
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string
    if (quote) {
      if (c === quote) quote = null
      else if (c === "\\" && quote === '"' && i + 1 < text.length) word += text[++i] as string
      else word += c
    } else if (c === '"' || c === "'") {
      quote = c
      word ??= ""
    } else if (c === "#" && word === null) while (i + 1 < text.length && text[i + 1] !== "\n") i++
    else if (c === "\\" && i + 1 < text.length) word = (word ?? "") + text[++i]
    else if (/\s/.test(c) && c !== "\n") end()
    else if (/[;&|\n()`]/.test(c)) {
      end()
      if (words.length > 0) out.push(words)
      words = []
    } else word = (word ?? "") + c
  }
  end()
  if (words.length > 0) out.push(words)
  return withValues(out.flatMap(afterCd))
}

export function roveWords(words: readonly string[]): readonly string[] | null {
  let i = 0
  while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i] as string) || PREFIXES.has(words[i] as string))) i++
  if (RUNNERS.has(base(words[i] ?? ""))) {
    i++
    while (i < words.length && ((words[i] as string).startsWith("-") || words[i] === "run" || words[i] === "x")) i++
  }
  return ROVE.test(words[i] ?? "") ? words.slice(i + 1) : null
}

interface Call {
  readonly path: readonly string[]
  readonly args: readonly string[]
  readonly heredoc?: number
}

const VERBED = new Set([
  "bot",
  "mod",
  "theme",
  "weixin",
  "lark",
  "machine",
  "daemon",
  "gateway",
  "mcp",
  "repo",
  "skill",
])
const TOP = new Set(["doctor", "update", "config", "reset", "export", "web", "completions", "feedback"])

function callIn(words: readonly string[]): Call | null {
  const rest = roveWords(words)
  if (!rest) return null
  const [sub, a, b] = rest
  if (sub === "api" && a && !a.startsWith("-"))
    return { path: ["api", a === "spawn-task" ? "add" : a], args: rest.slice(2) }
  if (sub === "inbox" && a === "token" && b) return { path: ["inbox", "token", b], args: rest.slice(3) }
  if ((sub === "inbox" || VERBED.has(sub ?? "")) && a && !a.startsWith("-"))
    return { path: [sub as string, a], args: rest.slice(2) }
  return TOP.has(sub ?? "") ? { path: [sub as string], args: rest.slice(1) } : null
}

export const changesSomething = (words: readonly string[]): boolean => {
  const call = callIn(words)
  return call?.path[0] === "api" && CHANGES.test(call.path[1] as string)
}

export function roveCall(command: string): Call | null {
  const segments = commandSegments(command)
  const at = segments.findIndex(changesSomething)
  const chosen = at < 0 ? segments.map((words) => callIn(words) !== null).lastIndexOf(true) : at
  const call = segments[chosen] && callIn(segments[chosen])
  if (!call) return null
  const texts = segments.slice(0, chosen).flat()
  return { ...call, heredoc: texts.filter((word) => word.startsWith("<<")).length }
}

function reader(args: readonly string[]) {
  const at = (name: string) => args.findIndex((w) => w === `--${name}` || w.startsWith(`--${name}=`))
  const get = (name: string): string | undefined => {
    const i = at(name)
    if (i < 0) return undefined
    const w = args[i] as string
    if (w.includes("=")) return w.slice(w.indexOf("=") + 1)
    const next = args[i + 1]
    return next !== undefined && !next.startsWith("--") ? next : undefined
  }
  const has = (name: string): boolean => at(name) >= 0
  const loose = (valued: readonly string[]): string[] =>
    args.filter((w, i) => !w.startsWith("-") && !valued.some((name) => args[i - 1] === `--${name}`))
  return { get, has, loose }
}

type Args = ReturnType<typeof reader>

const WEB_VALUED_FLAGS = ["id", "task-id", "wait-until", "timeout-ms", "out", "owner", "reason", "url"] as const

function webUrlArg(a: Args): string | undefined {
  const fromFlag = a.get("url")
  if (fromFlag) return fromFlag
  return a.loose(WEB_VALUED_FLAGS).find((w) => /^https?:\/\//i.test(w))
}

function apiKey(verb: string, a: Args): string | null {
  const many = a.has("task-ids") || a.has("group")
  switch (verb) {
    case "panel-show": {
      const view = a.get("view")
      if (view === "browser" && !a.get("path")) return webHost(a.get("url")) ? "browserUrl" : "browser"
      if (view === "files" || view === "browser") return a.get("path") ? "file" : "files"
      return view === "diff" ? "diff" : "panel"
    }
    case "web": {
      const sub = a.loose(WEB_VALUED_FLAGS)[0]
      if (sub === "nav" || (sub === "tab" && a.loose(WEB_VALUED_FLAGS)[1] === "new")) {
        if (!webHost(webUrlArg(a))) return "web"
        return a.has("background") ? "webNavBackground" : "webNav"
      }
      if (sub === "screenshot") return "webScreenshot"
      if (sub === "snap") return "webSnap"
      if (sub === "handoff" || (sub === "tab" && a.loose(WEB_VALUED_FLAGS)[1] === "handoff")) return "webHandoff"
      return "web"
    }
    case "send":
      return a.has("repo") ? "sendRepo" : a.has("task-id") ? "send" : "sendBack"
    case "add":
      return a.has("count") || a.has("agents") ? "addMany" : a.get("title") ? "add" : "addBare"
    case "update":
      return a.has("progress") ? "progress" : a.get("title") ? "rename" : "update"
    case "bot-create":
      return a.get("name") ? "botCreate" : null
    case "bot-rename":
      return a.get("name") ? (a.has("id") ? "botRename" : "botRenameSelf") : null
    case "bot-describe":
      return "botDescribe"
    case "bot-chat":
      return "botChat"
    case "bot-look":
      return a.has("look") ? "botLook" : "botLookParts"
    case "notify":
      return `notify${a.has("push") ? "Push" : ""}${a.get("title") ? "" : "Bare"}`
    case "page-publish":
      return a.get("title") ? verb : "pagePublishBare"
    case "gate-raise":
      return a.has("replaces") ? "gateReplace" : verb
    case "delete":
    case "archive":
    case "unarchive":
      return many ? `${verb}Many` : verb
    case "search":
      return a.get("query") ? verb : "searchBare"
    case "deliveries":
      return a.get("task-id") ? verb : "deliveriesAll"
    case "issue-create":
      return a.get("title") ? verb : "issueCreateBare"
    case "routine-create":
      return a.get("name") ? verb : "routineCreateBare"
    case "workitem-start":
      return a.get("number") ? verb : "workitemStartBare"
    default:
      return verb in apiEn ? verb : null
  }
}

function cliKey(path: readonly string[], a: Args): { key: string; count?: number; bot?: string } | null {
  const [sub, verb, action] = path
  if (sub === "inbox" && verb === "token") {
    const bot = a.get("bot")
    const count = a.loose(["bot"]).length
    switch (action) {
      case "add":
        return { key: bot === "self" ? "inbox.tokenAddSelf" : "inbox.tokenAdd" }
      case "list":
        return { key: "inbox.tokenList" }
      case "bind":
        return bot ? { key: bot === "self" ? "inbox.bindSelf" : "inbox.bind", count, bot } : null
      case "unbind":
        return { key: "inbox.unbind", count }
      case "issue":
        return { key: "inbox.tokenIssue" }
      case "revoke":
        return { key: "inbox.tokenRevoke" }
      case "edit":
        return { key: "inbox.tokenEdit" }
      case "webhook":
        return { key: "inbox.tokenWebhook" }
      default:
        return null
    }
  }
  if (sub === "bot" && verb === "create") return { key: "api.botCreate" }
  if (sub === "bot" && verb === "list") return { key: "api.bots" }
  if (sub === "feedback") return { key: "api.feedback" }
  const group = verb === undefined ? cliEn.top : (cliEn as Record<string, Record<string, string>>)[sub as string]
  const leaf = verb ?? (sub as string)
  if (!group || !(leaf in group)) return null
  return { key: `${verb === undefined ? "top" : sub}.${leaf}` }
}

export interface ShownPage {
  readonly taskId?: string
  readonly view: "browser" | "files" | "diff"
  readonly url?: string
  readonly path?: string
}

function pageOf(verb: string, a: Args): ShownPage | undefined {
  const url = verb === "web" ? webUrlArg(a) : a.get("url")
  if (verb === "web" && (!webHost(url) || apiKey(verb, a) !== "webNav")) return undefined
  const typed = verb === "web" ? "browser" : a.get("view")
  if (typed !== "browser" && typed !== "files" && typed !== "diff") return undefined
  const id = a.get("task-id")
  const at = id && /^\w+$/.test(id) ? { taskId: id } : {}
  const path = verb === "web" ? undefined : a.get("path")
  if (path?.includes("$")) return undefined
  if (typed === "browser" && path) {
    const file = /\.html?$/i.test(path) ? path : `${path.replace(/\/+$/, "")}/index.html`
    return { ...at, view: "files", path: file.replace(/^\.\//, "") }
  }
  if (typed === "browser") return url && webHost(url) ? { ...at, view: "browser", url } : undefined
  return { ...at, view: typed, ...(path ? { path: path.replace(/^\.\//, "") } : {}) }
}

export function roveApiBrief(
  input: unknown,
  titleOf: (taskId: string) => string | undefined,
): { summary: string; full?: string; panel?: true; page?: ShownPage; bot?: { name: string; id?: string } } | null {
  const command = (input as { command?: unknown } | null)?.command
  if (typeof command !== "string") return null
  const call = roveCall(command)
  if (!call) return null
  const a = reader(call.args)
  const api = call.path[0] === "api"
  const verb = call.path[1] as string
  const cli = api ? null : cliKey(call.path, a)
  const ids = (a.get("task-id") ?? a.get("task-ids") ?? "").split(/[\s,]+/).filter(Boolean)
  const first = ids.map(titleOf).find(Boolean)
  const who = first
  const named = api ? apiKey(verb, a) : cli?.key
  if (!named) return null
  const which = api && !who && `${named}Nameless` in apiEn ? `${named}Nameless` : named
  const agents = (a.get("agents") ?? "").split(",").reduce((n, part) => n + (Number(part.split(":")[1]) || 1), 0)
  const name = a.get("name") ?? (call.path[0] === "bot" ? a.loose([])[0] : undefined) ?? ""
  const vars = {
    who: who || t("rove.someone"),
    title: a.get("title") ?? "",
    question: a.get("question") ?? "",
    host: webHost(verb === "web" ? webUrlArg(a) : a.get("url")),
    path: a.get("path") ? base(a.get("path") as string) : "",
    repo: a.get("repo") ? base(a.get("repo") as string) : "",
    count: cli?.count ?? (Number(a.get("count")) || agents),
    progress: a.get("progress") ?? "",
    name,
    query: a.get("query") ?? "",
    number: a.get("number") ?? "",
    bot: cli?.bot ?? "",
  }
  const text =
    a.get("prompt") ??
    (verb === "send" || verb === "add" || verb === "dispatch" ? heredoc(command, call.heredoc) : undefined)
  const page = api && (verb === "panel-show" || verb === "web") ? pageOf(verb, a) : undefined
  const key = api ? `rove.api.${which}` : which.startsWith("api.") ? `rove.${which}` : `rove.cli.${which}`
  const said = t(key, vars)
  const several = who && ids.length > 1 ? t("rove.several", { first: who, n: ids.length - 1 }) : ""
  const shownWho = said.includes(`「${vars.who}」`) ? `「${vars.who}」` : vars.who
  return {
    summary: who ? (several ? said.replace(shownWho, () => several) : said) : said.replace(`「${vars.who}」`, ""),
    ...(api && text ? { full: text.replace(/\\n/g, "\n") } : {}),
    ...(api && verb === "panel-show" ? { panel: true } : {}),
    ...(page ? { page } : {}),
    ...(key === "rove.api.botCreate" ? { bot: { name, ...(a.get("id") ? { id: a.get("id") as string } : {}) } } : {}),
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

const liveCommand = (tool: string): string => tool.replace(/^bash\s+/i, "")

export function liveToolBrief(tool: string, titleOf: (taskId: string) => string | undefined): string | null {
  const rove = roveApiBrief({ command: liveCommand(tool) }, titleOf)
  if (rove) return rove.summary
  const edit = tool.match(/^(edit|write|multiedit)\s+(.+)$/i)
  if (edit) {
    const own = ownFileBrief({ name: edit[1] as string, callId: tool, input: { file_path: edit[2]?.trim() } }, true)
    if (own) return own.summary
  }
  return null
}
