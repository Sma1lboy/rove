import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { locale, t } from "../../i18n/index.ts"
import { changesSomething, commandSegments, ownFileBrief, roveApiBrief, roveWords } from "../../mods/rove-api-brief.ts"
import { askLabel } from "../../ui/chat/ask-label.ts"
import { shellCommandsInCodexExecScript } from "../tool-results.ts"
import { type ToolLine, askedQuestions } from "../transcript-data.ts"

type Kind =
  | "edit"
  | "test"
  | "install"
  | "git"
  | "rove"
  | "run"
  | "find"
  | "web"
  | "read"
  | "list"
  | "look"
  | "wait"
  | "plan"
  | "agent"
  | "skill"
  | "listed"
  | "roveUse"

interface Act {
  readonly kind: Kind
  readonly what: string
  readonly changes?: boolean
}

export interface StepBrief {
  readonly name: string
  readonly summary: string
  readonly line: string
  readonly file?: boolean
  readonly asks?: true
  readonly said?: string
  readonly sentence?: true
  readonly whole?: true
}

export type TitleOf = (taskId: string) => string | undefined

const WHAT_CHARS = 60
const base = (path: string): string =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() ?? path
const clip = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length > WHAT_CHARS ? `${line.slice(0, WHAT_CHARS - 1)}…` : line
}
const quote = (text: string): string => {
  const first = text.replace(/\\(.)/g, "$1").split("|")[0] ?? ""
  return first.trim() ? `“${clip(first)}”` : ""
}
const host = (url: string): string => {
  try {
    return new URL(url).host.replace(/^www\./, "")
  } catch {
    return ""
  }
}

const KEYWORDS = new Set([
  "do",
  "then",
  "if",
  "elif",
  "else",
  "while",
  "until",
  "!",
  "{",
  "sudo",
  "nohup",
  "time",
  "exec",
  "coproc",
])
const SETUP = new Set(
  "cd pwd echo printf true false set export unset source . test [ [[ mkdir touch chmod for done fi esac case sleep which command type kill wait exit return local } date cmp id uname whoami basename dirname sort uniq cut tr column xargs shasum seq read shift break continue trap let declare typeset readonly select function in umask shopt pushd popd".split(
    " ",
  ),
)
const READERS = new Set(["cat", "sed", "head", "tail", "less", "bat", "nl", "wc", "jq", "awk"])
const LISTERS = new Set(["ls", "tree", "stat", "du", "file"])
const FINDERS = new Set(["rg", "grep", "ag", "fd", "find"])
const VALUED = /^(?:-[ABCegmtfd]|--(?:glob|type|include|exclude|max-count|context|lines|max-depth))$/
const SCRIPTS: Readonly<Record<string, string>> = {
  python: "Python",
  python3: "Python",
  node: "Node",
  bun: "Bun",
  deno: "Deno",
  ruby: "Ruby",
  perl: "Perl",
}
const SHELL = /^(?:ba|z|da)?sh$/
const MANAGERS = new Set(["bun", "npm", "pnpm", "yarn", "pip", "pip3", "uv", "brew", "cargo", "go", "make", "swift"])
const TESTERS = new Set(["vitest", "jest", "pytest", "playwright"])

const SCRIPTED = /\n|^\s*cd\b|(?:^|[;&|(]\s*)(?:for|while|until|if|case|select|function)\s/
const FOLDERS = /(?:~|(?<![\w:/]))\/(?:[^\s'"/]+\/)+/g

const loose = (args: readonly string[]): string[] =>
  args.filter((word, i) => !/^[-<>&\d]/.test(word) && !/\$[\w{(@*#?!$]/.test(word) && !VALUED.test(args[i - 1] ?? ""))

function writtenFile(args: readonly string[]): string | undefined {
  const at = args.findIndex((word) => /^>{1,2}(?!&)/.test(word))
  const target = at < 0 ? undefined : (args[at] as string).replace(/^>+/, "") || args[at + 1]
  return target && target !== "/dev/null" ? target : undefined
}

function segmentActs(given: readonly string[], titleOf: TitleOf, depth: number): Act[] {
  if (roveWords(given)) {
    const command = given.map((word) => `'${word.replaceAll("'", "")}'`).join(" ")
    const brief = roveApiBrief({ command }, titleOf)
    return brief
      ? [{ kind: "rove", what: brief.summary, changes: changesSomething(given) }]
      : [{ kind: "run", what: "rove" }]
  }
  let from = 0
  while (from < given.length && (KEYWORDS.has(given[from] as string) || /^[A-Za-z_]\w*=/.test(given[from] as string)))
    from++
  const words = given.slice(from)
  const program = base(words[0] ?? "")
  const args = words.slice(1)
  const script = args[args.findIndex((word) => /^-l?c$/.test(word)) + 1]
  if (SHELL.test(program) && script && args.some((word) => /^-l?c$/.test(word)))
    return depth > 2 ? [] : commandActs(script, titleOf, depth + 1)
  const written = program === "tee" ? loose(args)[0] : /^(?:cat|echo|printf)$/.test(program) && writtenFile(args)
  if (written) return [{ kind: "edit", what: base(written) }]
  if (program.length < 2 || SETUP.has(program) || /[^\w.+-]/.test(program)) return []
  const plain = loose(args)
  if (READERS.has(program)) {
    if (program === "sed" && args.some((word) => /^-i/.test(word)))
      return plain.slice(1).map((path) => ({ kind: "edit", what: base(path) }))
    const positional = args.filter((word) => !/^[-<>&]/.test(word))
    const files = loose(/^(?:sed|jq|awk)$/.test(program) ? positional.slice(1) : args)
    return files.filter((path) => !/[(){},;]|^\W+$/.test(path)).map((path) => ({ kind: "read", what: base(path) }))
  }
  if (LISTERS.has(program)) return [{ kind: "list", what: base(plain[0] ?? "") }]
  if (FINDERS.has(program)) {
    const named = args[args.findIndex((word) => /^-(?:i?name|e)$/.test(word)) + 1]
    const pattern = args.some((word) => /^-(?:i?name|e)$/.test(word)) ? named : program === "find" ? "" : plain[0]
    if (pattern && !/[\p{L}\p{N}]/u.test(pattern)) return []
    return [{ kind: "find", what: pattern ? quote(pattern) : base(plain[0] ?? "") }]
  }
  if (program === "git" && plain[0] === "ls-files") return [{ kind: "listed", what: "" }]
  if (program === "git") return [{ kind: "git", what: plain[0] ?? "" }]
  if (program === "curl" || program === "wget")
    return [{ kind: "web", what: args.map((word) => (/^https?:/.test(word) ? host(word) : "")).find(Boolean) ?? "" }]
  if (TESTERS.has(program) || (MANAGERS.has(program) && plain.slice(0, 2).some((word) => /^test\b/.test(word)))) {
    const file = plain.find((word) => /[./]/.test(word))
    return [{ kind: "test", what: file ? base(file) : "" }]
  }
  if (MANAGERS.has(program) && /^(?:install|add|i|ci|sync)$/.test(plain[0] ?? ""))
    return [{ kind: "install", what: plain.slice(1, 3).join(", ") || t("step.packages") }]
  const language = SCRIPTS[program]
  if (language) {
    const file = plain.find((word) => /\.\w+$/.test(word))
    if (file) return [{ kind: "run", what: base(file) }]
    if (args.some((word) => /^(?:-|-c|-e|<<.*)$/.test(word)))
      return [{ kind: "run", what: t("step.script", { language }) }]
  }
  const sub = plain.slice(0, 2).filter((word) => /^[a-z][\w:-]*$/i.test(word))
  return [{ kind: "run", what: [program, ...sub].join(" ") }]
}

function commandActs(given: string, titleOf: TitleOf, depth = 0): Act[] {
  const command = given.replace(/\$\{(?!\w+\})[^}]*\}/g, "$X").replace(/\*\([A-Za-z.]+\)/g, "*")
  if (command.includes("*** Begin Patch")) return patchActs(command)
  return commandSegments(command).flatMap((words) => segmentActs(words, titleOf, depth))
}

const patchActs = (patch: string): Act[] =>
  [...patch.matchAll(/\*\*\* (?:Update|Add|Delete) File: ([^\n\\]+)/g)].map(([, path = ""]) => ({
    kind: "edit",
    what: base(path.trim()),
  }))

const all = (code: string, pattern: RegExp): string[] => [...code.matchAll(pattern)].map(([, text = ""]) => text)

function scriptActs(code: string, titleOf: TitleOf): Act[] {
  const commands = /\bcmd\s*:\s*["'`]/.test(code) ? shellCommandsInCodexExecScript(code) : null
  const acts = commands ? commandActs(commands, titleOf) : []
  if (/\btools\.apply_patch\(/.test(code)) acts.push(...patchActs(code))
  if (/\btools\.web__run\(/.test(code)) {
    const seen = [
      ...all(code, /\bq\s*:\s*["'`]([^"'`]+)/g).map(quote),
      ...all(code, /\bref_id\s*:\s*["'`](https?:[^"'`]+)/g).map(host),
      ...all(code, /\bpattern\s*:\s*["'`]([^"'`]+)/g).map(quote),
    ]
    acts.push(...(seen.length > 0 ? seen : [""]).map((what): Act => ({ kind: "web", what })))
  }
  if (/\btools\.view_image\(/.test(code))
    acts.push(
      ...all(code, /\bpath\s*:\s*["'`]([^"'`]+)/g).map(
        (path): Act => ({ kind: "look", what: base(path.replace(/\$\{[^}]*\}/g, "…")) }),
      ),
    )
  if (/\btools\.write_stdin\(/.test(code)) acts.push({ kind: "wait", what: t("step.command") })
  if (/\btools\.update_plan\(/.test(code)) acts.push({ kind: "plan", what: "" })
  for (const [, server = "", tool = ""] of code.matchAll(/\btools\.mcp__(\w+?)__(\w+)\(/g))
    acts.push({ kind: "run", what: `${server} ${tool.replaceAll("_", " ")}` })
  if (acts.length === 0)
    for (const command of all(code, /\bload\([^)]*\)\)?\s*\(\s*(?:String\.raw)?`((?:[^`\\]|\\[\s\S])*)`/g))
      acts.push(...commandActs(command, titleOf))
  return acts.length > 0 ? acts : [{ kind: "run", what: t("step.someScript") }]
}

const TELLS_MOST: readonly Kind[] = ["edit", "test", "install"]
const GIT_CHANGES = /^(?:commit|push|merge|rebase|cherry-pick)$/

function briefOf(acts: readonly Act[]): StepBrief | null {
  if (acts.length === 0) return null
  const changed = acts.find((act) => act.kind === "git" && GIT_CHANGES.test(act.what))
  const count = (kind: Kind) => acts.filter((act) => act.kind === kind).length * (/^list/.test(kind) ? 0.5 : 1)
  const kind =
    TELLS_MOST.find((each) => count(each) > 0) ??
    (changed ? "git" : [...new Set(acts.map((act) => act.kind))].sort((a, b) => count(b) - count(a))[0])
  if (!kind) return null
  const told = kind === "git" && changed ? [changed] : acts.filter((act) => act.kind === kind && act.what)
  const whats = [...new Set(told.map((act) => act.what))]
  const first = whats[0] ?? ""
  if (kind === "rove") {
    const said = (told.find((act) => act.changes) ?? told.at(-1))?.what ?? ""
    return { name: "Rove", summary: said, line: said }
  }
  const summary = whats.length > 1 ? t("step.more", { first, n: whats.length - 1 }) : first
  const name = t(`step.${kind}`)
  return {
    name,
    summary,
    line: summary ? `${name} ${summary}` : name,
    ...(/^(?:edit|read|look)$/.test(kind) && summary ? { file: true } : {}),
    ...(/^(?:listed|roveUse)$/.test(kind) ? { whole: true } : {}),
  }
}

const EDITS = /edit|write|replace|create|patch/
const ASKS = /^(?:askuserquestion|request_user_input)$/i
const PLANS = /^(?:todowrite|task(?:create|update|list|get)|update_plan)$/

function toolActs(name: string, input: unknown, titleOf: TitleOf): Act[] {
  const own = name.toLowerCase()
  if (typeof input === "string") {
    if (input.includes("*** Begin Patch")) return patchActs(input)
    return own === "exec" ? scriptActs(input, titleOf) : []
  }
  const fields = new Map(
    Object.entries((input as object | null) ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  )
  const get = (...keys: string[]): string => {
    for (const key of keys) {
      const value = fields.get(key)
      if (typeof value === "string" && value.trim()) return value
      if (Array.isArray(value) && value.length > 0 && value.every((part) => typeof part === "string"))
        return value.map((part) => (/\s/.test(part) ? `'${part.replaceAll("'", "")}'` : part)).join(" ")
    }
    return ""
  }
  if (own === "wait") return [{ kind: "wait", what: t("step.command") }]
  const command = get("command", "cmd", "commandline")
  if (command) return commandActs(command, titleOf)
  if (PLANS.test(own)) {
    const todos = fields.get("todos")
    const now = Array.isArray(todos) ? todos.find((todo) => todo?.status === "in_progress") : undefined
    return [{ kind: "plan", what: clip(String(now?.activeForm ?? now?.content ?? get("subject", "activeform"))) }]
  }
  if (own === "skill")
    return [get("skill") === "rove" ? { kind: "roveUse", what: "" } : { kind: "skill", what: get("skill") }]
  if (/^(?:task|agent|spawn_agent)$/.test(own)) return [{ kind: "agent", what: clip(get("description")) }]
  const file = get("file_path", "path", "notebook_path", "targetfile", "absolutepath", "filepath")
  const sought = get("pattern", "query", "q")
  if (own.includes("web") && sought) return [{ kind: "web", what: quote(sought) }]
  if (get("url")) return [{ kind: "web", what: host(get("url")) }]
  if (sought) return [{ kind: "find", what: quote(sought) }]
  if (file) return [{ kind: EDITS.test(own) ? "edit" : /image/.test(own) ? "look" : "read", what: base(file) }]
  return []
}

export const withoutName = (name: string, said: string): string =>
  name && said.toLowerCase().startsWith(`${name.toLowerCase()} `) ? said.slice(name.length).trimStart() : said

const inEnglish = (said: string): boolean => /\p{L}/u.test(said) && !/[^\P{L}\p{Script=Latin}]/u.test(said)

export function stepBrief(
  tool: { readonly name: string; readonly callId: string; readonly input?: unknown },
  titleOf: TitleOf,
  running: boolean,
): StepBrief {
  if (ASKS.test(tool.name) || askedQuestions(tool.input).length > 0) {
    const name = t("transcript.question")
    return { name, summary: clip(askedQuestions(tool.input)[0] ?? ""), line: name, asks: true }
  }
  const own = ownFileBrief(tool, running)
  if (own) return { name: own.name, summary: own.summary, line: own.summary }
  const { command, description: said } = (tool.input ?? {}) as { command?: unknown; description?: unknown }
  const brief =
    briefOf(toolActs(tool.name, tool.input, titleOf)) ??
    (typeof command === "string" && command.trim() !== ""
      ? briefOf([
          { kind: "run", what: SCRIPTED.test(command) ? t("step.someScript") : clip(command.replace(FOLDERS, "")) },
        ])
      : null)
  if (brief && brief.name !== "Rove" && /^(?:bash|powershell)$/i.test(tool.name) && typeof said === "string" && said)
    return locale.get() !== "en" && inEnglish(said)
      ? { ...brief, said }
      : { name: brief.name, summary: clip(said), line: clip(said), sentence: true }
  if (brief) return brief
  const name = tool.name.replace(/^mcp__/, "").replace(/_+/g, " ")
  return { name, summary: "", line: name }
}

export function labelTool(
  label: string,
  callId = "",
): { name: string; summary: string; input: unknown; callId: string } {
  const [, name = label, rest = ""] = label.match(/^(\w+)\s+([\s\S]+)$/) ?? []
  const input = /^bash$/i.test(name)
    ? { command: rest }
    : /^(?:edit|write|multiedit|read)$/i.test(name)
      ? { file_path: rest.split(", ")[0] }
      : /^websearch$/i.test(name)
        ? { query: rest }
        : undefined
  return input || !rest ? { callId, name, summary: rest, input } : { callId, name: label, summary: "", input }
}

const ON_SCREEN: Readonly<Record<string, readonly [name: string, field: string]>> = {
  update: ["Edit", "file_path"],
  search: ["Grep", "pattern"],
  fetch: ["WebFetch", "url"],
  "web search": ["WebSearch", "query"],
  task: ["Task", "description"],
  agent: ["Task", "description"],
  explore: ["Task", "description"],
  skill: ["Skill", "skill"],
}

function screenTool(name: string, arg: string): ReturnType<typeof labelTool> {
  const known = ON_SCREEN[name.toLowerCase()]
  const said = arg.match(/^(?:\w+: )?"(.*?)"/)?.[1] ?? arg
  if (known) return { callId: "", name: known[0], summary: arg, input: { [known[1]]: said } }
  const tool = labelTool(`${name} ${arg}`)
  return tool.input ? tool : { ...tool, name: name.replace(" - ", " ") }
}

const COUNTED: readonly (readonly [says: RegExp, kind: Kind])[] = [
  [/^search(?:ing|ed) the web\b|^fetch(?:ing|ed)\b/, "web"],
  [/^search(?:ing|ed)\b/, "find"],
  [/^read(?:ing)?\b/, "read"],
  [/^list(?:ing|ed)\b/, "list"],
  [/^r[au]n(?:ning)?\b/, "run"],
  [/^(?:edit(?:ing|ed)|writ(?:ing|ten)|wrote|updat(?:ing|ed)|creat(?:ing|ed))\b/, "edit"],
]
const THOUGHT = /^(?:thinking|thought)(?: for \d.*)?$/
const THINGS = ["files", "patterns", "directory", "directories", "commands", "urls", "pages", "times"]
const NOUNS: Partial<Record<Kind, string>> = { read: "files", edit: "files", find: "patterns", run: "commands" }
const FAILED = /^(\d+) failed$/

interface Counted {
  readonly running: boolean
  readonly failed: number
  readonly steps: number
  readonly acts: readonly Act[]
}

export function counted(text: string): Counted | null {
  const said = text
    .toLowerCase()
    .replace(/\s*\([^)]*\)?$/, "")
    .replace(/\s*(?:…|\.\.\.)$/, "")
  const acts: Act[] = []
  let failed = 0
  let steps = 0
  let thought = false
  for (const clause of said.split(/,\s*(?:and )?|\s·\s/)) {
    const bad = clause.match(FAILED)?.[1]
    if (bad) failed += Number(bad)
    else if (THOUGHT.test(clause)) thought = true
    else {
      const [, number, thing = ""] = clause.match(/ (\d+)(?: (?:shell |bash )?(\w+))?$/) ?? []
      if (!number || !THINGS.some((known) => known.startsWith(thing))) return null
      const kind = COUNTED.find(([says]) => says.test(clause))?.[1]
      const noun = kind && NOUNS[kind]
      const what = noun ? t(`step.${noun}${number === "1" ? "One" : ""}`, { n: number }) : ""
      steps += Number(number)
      if (kind) acts.push(...Array.from({ length: Math.min(Number(number), 99) }, () => ({ kind, what })))
    }
  }
  if (acts.length === 0 && !thought) return null
  return { running: /^\w+ing\b/.test(said), failed, steps, acts }
}

export function countedBrief(line: Counted, tools: readonly ToolLine[], titleOf: TitleOf): StepBrief {
  const [only] = tools
  const saved =
    only && tools.length === 1
      ? stepBrief(only, titleOf, line.running)
      : briefOf(tools.flatMap((tool) => toolActs(tool.name, tool.input, titleOf)))
  if (saved && line.acts.some(({ kind }) => kind === "run" || t(`step.${kind}`) === saved.name)) return saved
  const name = t("transcript.thinking")
  return briefOf(line.acts) ?? { name, summary: "", line: name }
}

type ScreenStep = Pick<Extract<ScreenBlock, { kind: "tool" }>, "name" | "arg" | "state" | "answers">

const plainText = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, "")

export function sameStep(block: ScreenStep, tool: ToolLine, titleOf: TitleOf): boolean {
  const { command } = (tool.input ?? {}) as { command?: unknown }
  const asRun = typeof command === "string"
  const own = stepBrief(asRun ? { ...tool, input: { command } } : tool, titleOf, true)
  const line = block.name ? null : counted(block.arg)
  if (line) return line.acts.some(({ kind }) => kind === "run" || t(`step.${kind}`) === own.name)
  const shown = screenBrief(block, titleOf)
  const typed = plainText(block.arg)
  return (
    shown.name === own.name &&
    (shown.summary === own.summary || (asRun && typed !== "" && plainText(command).startsWith(typed)))
  )
}

export const askAnswered = (menu: unknown, blocks: readonly ScreenBlock[] = []): boolean =>
  !menu && blocks.some((block) => block.kind === "tool" && block.answers !== undefined)

export function screenBrief(block: ScreenStep, titleOf: TitleOf, saved?: ToolLine): StepBrief {
  const running = block.state === "running"
  if (block.answers) {
    const name = t("transcript.roveGate")
    return { name, summary: block.answers.map((answer) => askLabel(answer).text).join(" · "), line: name }
  }
  if (!block.name) {
    const line = counted(block.arg)
    return line ? countedBrief(line, saved ? [saved] : [], titleOf) : { name: "", summary: block.arg, line: block.arg }
  }
  const brief = stepBrief(screenTool(block.name, block.arg), titleOf, running)
  return running && saved && sameStep(block, saved, titleOf) ? stepBrief(saved, titleOf, true) : brief
}
