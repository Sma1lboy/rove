import { closeSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { type CanUseTool, type Options, type PermissionMode, query } from "@anthropic-ai/claude-agent-sdk"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/file-watch-trigger"
import { botEndpointEnv } from "../../bots/endpoint.ts"
import { createDaemonReporter } from "../daemon-reporter.ts"
import type { EngineActivityDetail, EngineActivityKind } from "../hook-events.ts"
import { findClaudeBinary } from "./binary.ts"
import {
  SDK_MODES,
  type SdkAsk,
  type SdkControl,
  type SdkLive,
  type SdkMode,
  sdkControlPath,
  sdkLivePath,
} from "./sdk-live.ts"

const PASTE_START = "\x1b[200~"
const PASTE_END = "\x1b[201~"
const FLUSH_MS = 50
const CONTROL_MS = 50

export interface SdkRunnerArgs {
  readonly resume?: string
  readonly sessionId?: string
  readonly model?: string
  readonly effort?: string
  readonly mode?: SdkMode
  readonly addDirs: readonly string[]
  readonly prompt?: string
}

const VALUE_FLAGS = new Set([
  "--resume",
  "-r",
  "--session-id",
  "--model",
  "--effort",
  "--permission-mode",
  "--settings",
])
const isMode = (value: string | undefined): value is SdkMode => SDK_MODES.includes(value as SdkMode)

export function parseSdkRunnerArgs(argv: readonly string[]): SdkRunnerArgs {
  const values = new Map<string, string>()
  const addDirs: string[] = []
  const words: string[] = []
  let bypass = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === "--dangerously-skip-permissions") bypass = true
    else if (arg.startsWith("--add-dir=")) addDirs.push(arg.slice("--add-dir=".length))
    else if (VALUE_FLAGS.has(arg)) values.set(arg, argv[++i] ?? "")
    else if (!arg.startsWith("-")) words.push(arg)
  }
  const asked = values.get("--permission-mode")
  const mode = bypass ? "bypassPermissions" : isMode(asked) ? asked : undefined
  const resume = values.get("--resume") ?? values.get("-r")
  return {
    ...(resume ? { resume } : {}),
    ...(values.get("--session-id") ? { sessionId: values.get("--session-id") } : {}),
    ...(values.get("--model") ? { model: values.get("--model") } : {}),
    ...(values.get("--effort") ? { effort: values.get("--effort") } : {}),
    ...(mode ? { mode } : {}),
    addDirs,
    ...(words.length > 0 ? { prompt: words.join(" ") } : {}),
  }
}

export interface TypedInput {
  line(text: string): void
  interrupt(hard: boolean): void
  cycle(): void
  echo(text: string): void
}

export function typedInput(on: TypedInput): (chunk: string) => void {
  let typed = ""
  let pasting = false
  let held = ""
  return (chunk) => {
    let data = held + chunk
    held = ""
    while (data.length > 0) {
      if (pasting) {
        const end = data.indexOf(PASTE_END)
        if (end === -1) {
          let keep = Math.min(PASTE_END.length - 1, data.length)
          while (keep > 0 && !PASTE_END.startsWith(data.slice(-keep))) keep--
          const body = data.slice(0, data.length - keep)
          typed += body
          on.echo(body)
          held = data.slice(data.length - keep)
          return
        }
        typed += data.slice(0, end)
        on.echo(data.slice(0, end))
        data = data.slice(end + PASTE_END.length)
        pasting = false
        continue
      }
      if (data.startsWith(PASTE_START)) {
        pasting = true
        data = data.slice(PASTE_START.length)
        continue
      }
      const ch = data[0] as string
      if (ch === "\x1b") {
        if (data === "\x1b") return on.interrupt(false)
        const rest = data.slice(1)
        const csi = /^\[[0-9;?]*[ -/]*[@-~]/.exec(rest)
        if (csi) {
          if (csi[0] === "[Z") on.cycle()
          data = rest.slice(csi[0].length)
          continue
        }
        if (/^\[[0-9;?]*$/.test(rest)) {
          held = data
          return
        }
        on.interrupt(false)
        data = data.slice(1)
        continue
      }
      data = data.slice(1)
      if (ch === "\r" || ch === "\n") {
        const text = typed
        typed = ""
        on.line(text)
      } else if (ch === "\x03") on.interrupt(true)
      else if (ch === "\x7f" || ch === "\b") {
        if (typed.length > 0) {
          typed = typed.slice(0, -1)
          on.echo("\b \b")
        }
      } else if (ch >= " " || ch === "\t") {
        typed += ch
        on.echo(ch)
      }
    }
  }
}

function toolLabel(name: string, input: Record<string, unknown>): string {
  const arg = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? input.prompt
  const text = typeof arg === "string" ? arg.replace(/\s+/g, " ").slice(0, 160) : ""
  return text ? `${name} ${text}` : name
}

interface Question {
  readonly question: string
  readonly options: readonly { readonly label: string; readonly description?: string }[]
}

export async function runClaudeSdkSubcommand(argv: readonly string[]): Promise<void> {
  const args = parseSdkRunnerArgs(argv)
  const cwd = process.cwd()
  const taskId = process.env.ROVE_TASK_ID?.trim()
  const tabId = process.env.ROVE_TAB_ID?.trim()
  const livePath = taskId && tabId ? sdkLivePath(taskId, tabId) : null
  const controlPath = taskId && tabId ? sdkControlPath(taskId, tabId) : null

  const out = (text: string): void => void process.stdout.write(text.replace(/\r?\n/g, "\r\n"))
  let atLineStart = true
  const say = (text: string): void => {
    if (!text) return
    out(text)
    atLineStart = text.endsWith("\n")
  }
  const fresh = (): void => {
    if (!atLineStart) say("\n")
  }
  const dim = (text: string): void => say(`\x1b[2m${text}\x1b[0m\n`)

  const reporter = createDaemonReporter(cwd, "claude")
  let sessionId = args.resume ?? args.sessionId ?? ""
  const report = (kind: EngineActivityKind, detail?: EngineActivityDetail): void =>
    void reporter.report(kind, sessionId, "", detail)
  const title = (working: boolean): void => void process.stdout.write(`\x1b]0;${working ? "⠂" : "✳"} Claude\x07`)

  let state: Omit<SdkLive, "pid"> = {
    working: false,
    mode: args.mode ?? null,
    text: "",
    settled: "",
    tool: null,
    ask: null,
    model: args.model ?? botEndpointEnv().ANTHROPIC_MODEL ?? null,
  }
  let timer: ReturnType<typeof setTimeout> | null = null
  const write = (): void => {
    timer = null
    if (!livePath) return
    try {
      mkdirSync(dirname(livePath), { recursive: true })
      writeFileSync(`${livePath}.tmp`, JSON.stringify({ pid: process.pid, ...state } satisfies SdkLive))
      renameSync(`${livePath}.tmp`, livePath)
    } catch {}
  }
  const set = (patch: Partial<Omit<SdkLive, "pid">>): void => {
    state = { ...state, ...patch }
    timer ??= setTimeout(write, FLUSH_MS)
  }

  const waiting: unknown[] = []
  let wake: (() => void) | null = null
  async function* prompts(): AsyncGenerator<never> {
    for (;;) {
      while (waiting.length > 0) yield waiting.shift() as never
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
  }
  const submit = (text: string): void => {
    waiting.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null })
    wake?.()
    if (text === "/clear") set({ settled: "", text: "" })
    begin()
  }
  const begin = (): void => {
    if (state.working) return
    set({ working: true })
    title(true)
    report("turn-start")
  }

  let answer: ((key: string) => void) | null = null
  const ask = (card: SdkAsk): Promise<string> => {
    fresh()
    say(`\x1b[33m? ${card.title}\x1b[0m\n`)
    for (const line of card.body) dim(`  ${line}`)
    card.options.forEach((option, i) => say(`  ${i + 1}) ${option.label}\n`))
    set({ ask: card })
    report("awaiting-input", { waiting: "permission", note: card.title })
    return new Promise<string>((resolve) => {
      answer = (key) => {
        answer = null
        set({ ask: null })
        report("turn-start")
        resolve(key)
      }
    })
  }

  const canUseTool: CanUseTool = async (name, input, o) => {
    const id = o.toolUseID
    if (name === "AskUserQuestion" && Array.isArray(input.questions)) {
      const answers: Record<string, string> = {}
      for (const [i, q] of (input.questions as Question[]).entries()) {
        const key = await ask({
          id: `${id}:${i}`,
          title: q.question,
          body: [],
          options: q.options.map((option, n) => ({
            key: String(n),
            label: option.label,
            ...(option.description ? { detail: option.description } : {}),
          })),
        })
        const picked = q.options[Number(key)]
        if (!picked) return { behavior: "deny", message: "The user dismissed the question." }
        answers[q.question] = picked.label
      }
      return { behavior: "allow", updatedInput: { ...input, answers } }
    }
    const always = o.suggestions && o.suggestions.length > 0
    const plan = typeof input.plan === "string" ? input.plan.split("\n") : null
    const key = await ask({
      id,
      title: o.title ?? `Allow ${o.displayName ?? name}?`,
      body: plan ?? [toolLabel(name, input), ...(o.description ? [o.description] : [])],
      options: [
        { key: "allow", label: "Allow" },
        ...(always ? [{ key: "always", label: "Always allow" }] : []),
        { key: "deny", label: "Deny" },
      ],
    })
    if (key === "allow") return { behavior: "allow", updatedInput: input }
    if (key === "always") return { behavior: "allow", updatedInput: input, updatedPermissions: o.suggestions }
    return { behavior: "deny", message: "The user denied this." }
  }

  const endpoint = botEndpointEnv()
  const options: Options = {
    cwd,
    pathToClaudeCodeExecutable: await findClaudeBinary(),
    includePartialMessages: true,
    systemPrompt: { type: "preset", preset: "claude_code" },
    settingSources: ["user", "project", "local"],
    canUseTool,
    ...(args.resume ? { resume: args.resume } : args.sessionId ? { sessionId: args.sessionId } : {}),
    ...(args.model ? { model: args.model } : {}),
    ...(args.effort ? { extraArgs: { effort: args.effort } } : {}),
    ...(args.addDirs.length > 0 ? { additionalDirectories: [...args.addDirs] } : {}),
    ...(args.mode ? { permissionMode: args.mode as PermissionMode } : {}),
    ...(args.mode === "bypassPermissions" ? { allowDangerouslySkipPermissions: true } : {}),
    stderr: (data) => dim(data.trimEnd()),
    ...(Object.keys(endpoint).length > 0 ? { env: { ...(process.env as Record<string, string>), ...endpoint } } : {}),
  }
  const session = query({ prompt: prompts(), options })

  const setMode = (mode: SdkMode): void => {
    void session.setPermissionMode(mode as PermissionMode).then(
      () => {
        set({ mode })
        dim(`mode: ${mode}`)
      },
      (err) => dim(`mode not changed: ${err instanceof Error ? err.message : String(err)}`),
    )
  }
  const control = (line: string): void => {
    let got: SdkControl
    try {
      got = JSON.parse(line) as SdkControl
    } catch {
      return
    }
    if (got.op === "answer" && state.ask?.id === got.id) answer?.(got.key)
    else if (got.op === "mode" && SDK_MODES.includes(got.mode)) setMode(got.mode)
    else if (got.op === "model" && typeof got.model === "string" && got.model)
      void session.setModel(got.model).then(
        () => set({ model: got.model }),
        (err) => dim(`model not changed: ${err instanceof Error ? err.message : String(err)}`),
      )
  }

  let read = 0
  let stopControl = (): void => {}
  if (controlPath) {
    mkdirSync(dirname(controlPath), { recursive: true })
    writeFileSync(controlPath, "")
    const drain = (): void => {
      let size = 0
      try {
        size = statSync(controlPath).size
      } catch {
        return
      }
      if (size < read) read = 0
      if (size === read) return
      const fd = openSync(controlPath, "r")
      const bytes = Buffer.alloc(size - read)
      readSync(fd, bytes, 0, bytes.length, read)
      closeSync(fd)
      const text = bytes.toString("utf8")
      const whole = text.lastIndexOf("\n") + 1
      read += Buffer.byteLength(text.slice(0, whole))
      for (const line of text.slice(0, whole).split("\n")) if (line) control(line)
    }
    stopControl = startFileWatchTrigger({
      filePath: controlPath,
      debounceMs: CONTROL_MS,
      onTrigger: drain,
      onError: () => {},
    })
  }

  let closing = false
  let interrupted = false
  const shutdown = (code: number): void => {
    if (closing) return
    closing = true
    stopControl()
    if (timer) clearTimeout(timer)
    for (const path of [livePath, controlPath]) if (path) rmSync(path, { force: true })
    process.stdout.write("\x1b[?2004l")
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    void reporter
      .report("session-end", sessionId, "")
      .catch(() => {})
      .finally(() => {
        reporter.close()
        process.exit(code)
      })
  }

  const feed = typedInput({
    echo: (text) => {
      out(text)
      atLineStart = false
    },
    cycle: () => setMode(SDK_MODES[(SDK_MODES.indexOf(state.mode ?? "default") + 1) % SDK_MODES.length] as SdkMode),
    interrupt: (hard) => {
      if (state.ask) return answer?.("deny")
      if (state.working) {
        interrupted = true
        return void session.interrupt().catch(() => {})
      }
      if (hard) shutdown(0)
    },
    line: (text) => {
      say("\n")
      const words = text.trim()
      if (state.ask) {
        const picked = state.ask.options[Number.parseInt(words, 10) - 1]
        if (picked) answer?.(picked.key)
        return
      }
      if (words) submit(words)
    },
  })
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", (chunk: string) => feed(chunk))
  process.stdin.on("end", () => shutdown(0))
  process.on("SIGTERM", () => shutdown(0))
  process.on("SIGHUP", () => shutdown(0))

  say("Claude (headless). Type a message and press Enter.\n")
  process.stdout.write("\x1b[?2004h")
  write()
  title(false)
  if (args.prompt) {
    say(`> ${args.prompt}\n`)
    submit(args.prompt)
  }

  try {
    for await (const message of session) {
      const m = message as {
        type: string
        subtype?: string
        parent_tool_use_id?: string | null
        permissionMode?: SdkMode
        session_id?: string
        event?: { type: string; content_block?: { type: string }; delta?: { type: string; text?: string } }
        message?: { content?: unknown }
        is_error?: boolean
        result?: string
        errors?: readonly string[]
      }
      if (m.type === "system") {
        if (m.subtype === "init" && m.session_id) {
          sessionId = m.session_id
          report("session-start")
        }
        if ((m.subtype === "init" || m.subtype === "status") && isMode(m.permissionMode))
          set({ mode: m.permissionMode })
        continue
      }
      if (m.parent_tool_use_id) continue
      if (m.type === "stream_event" && m.event) {
        const e = m.event
        if (e.type === "content_block_start" && e.content_block?.type === "text") {
          fresh()
          begin()
          set({ text: "" })
        } else if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
          say(e.delta.text)
          begin()
          set({ text: state.text + e.delta.text })
        }
      } else if (m.type === "assistant" && Array.isArray(m.message?.content)) {
        for (const block of m.message.content as {
          type: string
          text?: string
          name?: string
          input?: Record<string, unknown>
        }[]) {
          if (block.type === "text" && block.text) set({ settled: block.text, text: "" })
          else if (block.type === "tool_use" && block.name) {
            const label = toolLabel(block.name, block.input ?? {})
            fresh()
            dim(`[tool] ${label}`)
            begin()
            set({ tool: label })
          }
        }
      } else if (m.type === "user") set({ tool: null })
      else if (m.type === "result") {
        fresh()
        if (interrupted) dim("Interrupted.")
        else if (m.is_error) say(`\x1b[31m${m.errors?.join("\n") || m.result || m.subtype || "failed"}\x1b[0m\n`)
        set({ working: false, tool: null, text: "", ask: null })
        title(false)
        report(m.is_error ? "turn-failed" : interrupted ? "turn-interrupted" : "turn-complete")
        interrupted = false
      }
    }
  } catch (err) {
    fresh()
    say(`\x1b[31m${err instanceof Error ? err.message : String(err)}\x1b[0m\n`)
    shutdown(1)
  }
  shutdown(0)
}
