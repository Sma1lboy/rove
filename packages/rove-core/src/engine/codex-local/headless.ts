import { spawn } from "node:child_process"
import { basename } from "node:path"
import { createInterface } from "node:readline"
import { ASK_REPLIED, type HeadlessHost, type HeadlessMode, type HeadlessRunner, outputTail } from "../headless/live.ts"
import { findCodexBinary } from "./binary.ts"

export interface CodexHeadlessArgs {
  readonly resume?: string
  readonly model?: string
  readonly effort?: string
  readonly mode: HeadlessMode
  readonly prompt?: string
}

const BYPASS = "--dangerously-bypass-approvals-and-sandbox"
const VALUE_FLAGS = new Set(["-m", "--model", "-c", "--config", "-a", "--ask-for-approval", "-s", "--sandbox", "-p"])

export function parseCodexHeadlessArgs(argv: readonly string[]): CodexHeadlessArgs {
  const words: string[] = []
  let model: string | undefined
  let effort: string | undefined
  let mode: HeadlessMode = "default"
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === BYPASS || arg === "--yolo") mode = "bypassPermissions"
    else if (arg === "--full-auto") mode = mode === "bypassPermissions" ? mode : "auto"
    else if (VALUE_FLAGS.has(arg)) {
      const value = argv[++i] ?? ""
      if (arg === "-m" || arg === "--model") model = value
      const set = /^\s*model_reasoning_effort\s*=\s*"?([\w-]+)"?\s*$/.exec(value)
      if ((arg === "-c" || arg === "--config") && set) effort = set[1]
    } else if (!arg.startsWith("-")) words.push(arg)
  }
  const resume = words[0] === "resume" ? words[1] : undefined
  const rest = resume ? words.slice(2) : words
  return {
    ...(resume ? { resume } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    mode,
    ...(rest.length > 0 ? { prompt: rest.join(" ") } : {}),
  }
}

const POLICY: Record<string, { approval: string; sandbox: string; policy: Record<string, unknown> }> = {
  default: {
    approval: "on-request",
    sandbox: "workspace-write",
    policy: {
      type: "workspaceWrite",
      writableRoots: [],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
  },
  auto: {
    approval: "never",
    sandbox: "workspace-write",
    policy: {
      type: "workspaceWrite",
      writableRoots: [],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
  },
  bypassPermissions: { approval: "never", sandbox: "danger-full-access", policy: { type: "dangerFullAccess" } },
}

type Json = Record<string, unknown>
interface Question {
  readonly id: string
  readonly question: string
  readonly options: readonly { readonly label: string; readonly description: string }[] | null
}

function toolOf(item: Json): string | null {
  if (item.type === "commandExecution") return `Bash ${String(item.command ?? "").slice(0, 160)}`
  if (item.type === "fileChange") {
    const paths = Array.isArray(item.changes) ? (item.changes as { path?: string }[]).map((c) => c.path) : []
    return `Edit ${paths.filter(Boolean).join(", ")}`.trim()
  }
  if (item.type === "mcpToolCall") return `${String(item.server)}.${String(item.tool)}`
  if (item.type === "webSearch") return `WebSearch ${String(item.query ?? "")}`.trim()
  return null
}

export function createCodexNotifier(
  host: Pick<
    HeadlessHost,
    "turnStart" | "stream" | "tool" | "settle" | "turnEnd" | "note" | "compacting" | "compacted"
  > &
    Partial<Pick<HeadlessHost, "output">>,
  hooks?: { readonly onTurn?: (turnId: string) => void; readonly onModel?: (model: string) => void },
): (method: string, params: Record<string, unknown>) => void {
  let compacting = false
  let printed = ""
  return (method, params) => {
    const item = (params.item ?? {}) as Json
    if (method === "turn/started") {
      const turnObj = params.turn as Json | undefined
      hooks?.onTurn?.(String(turnObj?.id ?? ""))
      const turnModel = turnObj?.model ?? params.model
      if (typeof turnModel === "string" && turnModel) hooks?.onModel?.(turnModel)
      host.turnStart()
    } else if (method === "item/agentMessage/delta") host.stream(String(params.delta ?? ""))
    else if (method === "item/started") {
      if (item.type === "contextCompaction") {
        compacting = true
        host.compacting(true)
      } else {
        const label = toolOf(item)
        if (label) host.tool(label)
        if (item.type === "commandExecution") printed = ""
      }
    } else if (method === "item/commandExecution/outputDelta") {
      printed = outputTail(printed + String(params.delta ?? ""))
      host.output?.(printed)
    } else if (method === "item/completed") {
      if (item.type === "contextCompaction") {
        compacting = false
        host.compacted()
      } else if (item.type === "agentMessage" && typeof item.text === "string") host.settle(item.text)
      else if (toolOf(item)) host.tool(null)
    } else if (method === "thread/compacted") {
      if (compacting) {
        compacting = false
        host.compacted()
      }
    } else if (method === "turn/completed") {
      const done = (params.turn ?? {}) as { status?: string; model?: string; error?: { message?: string } | null }
      if (typeof done.model === "string" && done.model) hooks?.onModel?.(done.model)
      compacting = false
      hooks?.onTurn?.("")
      host.turnEnd(done.status === "failed" ? done.error?.message || "failed" : undefined)
    } else if (method === "error") host.note(String((params.error as Json | undefined)?.message ?? "error"))
  }
}

async function askQuestions(host: HeadlessHost, id: string, questions: readonly Question[]): Promise<Json> {
  const answers: Record<string, { answers: string[] }> = {}
  for (const q of questions) {
    const options = q.options ?? []
    const key = await host.ask({
      id: `${id}:${q.id}`,
      title: q.question,
      body: [],
      options: [
        ...options.map((o, n) => ({
          key: String(n),
          label: o.label,
          ...(o.description ? { detail: o.description } : {}),
        })),
        { key: "deny", label: "Skip" },
      ],
    })
    const picked = options[Number(key)]
    answers[q.id] = { answers: picked ? [picked.label] : [] }
    if (key === ASK_REPLIED) {
      for (const rest of questions) answers[rest.id] ??= { answers: [] }
      break
    }
  }
  return { answers }
}

async function approve(host: HeadlessHost, method: string, params: Json): Promise<Json> {
  const command = method === "item/commandExecution/requestApproval"
  const key = await host.ask({
    id: String(params.approvalId ?? params.itemId),
    title: command ? "Allow Codex to run this?" : "Allow Codex to change files?",
    body: [String(params.command ?? params.grantRoot ?? ""), String(params.reason ?? "")].filter(Boolean),
    options: [
      { key: "allow", label: "Allow" },
      { key: "always", label: "Always allow" },
      { key: "deny", label: "Deny" },
    ],
  })
  return { decision: key === "allow" ? "accept" : key === "always" ? "acceptForSession" : "decline" }
}

export const runCodexHeadless: HeadlessRunner = async (argv, host) => {
  const args = parseCodexHeadlessArgs(argv)
  const child = spawn(await findCodexBinary(), ["app-server", "--enable", "default_mode_request_user_input"], {
    cwd: host.cwd,
    stdio: ["pipe", "pipe", "pipe"],
  })
  createInterface({ input: child.stderr }).on("line", (line) => {
    if (/\b(ERROR|WARN)\b/.test(line)) host.note(line.slice(0, 300))
  })
  let next = 1
  const waiting = new Map<number, { resolve: (value: Json) => void; reject: (err: Error) => void }>()
  const write = (message: Json): void => void child.stdin.write(`${JSON.stringify(message)}\n`)
  const call = (method: string, params: Json): Promise<Json> =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      write({ id, method, params })
    })

  let mode = args.mode
  let model = args.model ?? null
  let thread = ""
  let turn = ""

  const serve = async (id: unknown, method: string, params: Json): Promise<void> => {
    try {
      const result =
        method === "item/tool/requestUserInput"
          ? await askQuestions(host, String(params.itemId), params.questions as Question[])
          : method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval"
            ? await approve(host, method, params)
            : null
      if (result) write({ id, result })
      else write({ id, error: { code: -32601, message: `Rove does not answer ${method}` } })
    } catch (err) {
      write({ id, error: { code: -32603, message: err instanceof Error ? err.message : String(err) } })
    }
  }
  const notify = createCodexNotifier(host, {
    onTurn: (id) => {
      turn = id
    },
    onModel: (nextModel) => {
      if (nextModel === model) return
      model = nextModel
      host.update({ model })
    },
  })
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject)
    child.on("exit", (code) => (code ? reject(new Error(`codex app-server exited with code ${code}`)) : resolve()))
  })
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message: Json
    try {
      message = JSON.parse(line) as Json
    } catch {
      return
    }
    const method = typeof message.method === "string" ? message.method : null
    if (method && message.id !== undefined) void serve(message.id, method, (message.params ?? {}) as Json)
    else if (method) notify(method, (message.params ?? {}) as Json)
    else {
      const pending = waiting.get(Number(message.id))
      waiting.delete(Number(message.id))
      const error = message.error as { message?: string } | undefined
      if (error) pending?.reject(new Error(error.message ?? "codex app-server error"))
      else pending?.resolve((message.result ?? {}) as Json)
    }
  })

  await call("initialize", { clientInfo: { name: "rove", title: "Rove", version: "1" }, capabilities: null })
  write({ method: "initialized" })
  void call("model/list", {})
    .then((reply) => {
      const data = Array.isArray(reply.data)
        ? (reply.data as readonly { id?: string; model?: string; displayName?: string; hidden?: boolean }[])
        : []
      const models = data
        .filter((m) => m.hidden !== true && (m.model || m.id))
        .map((m) => {
          const id = (m.model || m.id) as string
          return { id, ...(m.displayName ? { label: m.displayName } : {}) }
        })
      if (models.length > 0) host.update({ models })
    })
    .catch(() => {})
  const settings = (): Json => ({
    cwd: host.cwd,
    approvalPolicy: POLICY[mode]?.approval,
    sandbox: POLICY[mode]?.sandbox,
    ...(model ? { model } : {}),
    ...(args.effort ? { config: { model_reasoning_effort: args.effort } } : {}),
  })
  const open = async (resume?: string): Promise<void> => {
    const reply = await call(resume ? "thread/resume" : "thread/start", {
      ...settings(),
      ...(resume ? { threadId: resume } : {}),
    })
    thread = String((reply.thread as Json | undefined)?.id ?? "")
    if (typeof reply.model === "string" && reply.model) {
      model = reply.model
      host.update({ model })
    }
    host.session(thread)
  }
  await open(args.resume).catch(async (err) => {
    if (!args.resume) throw err
    host.note(
      `could not resume ${args.resume}: ${err instanceof Error ? err.message : String(err)}; starting a new conversation`,
    )
    await open()
  })

  return {
    mode,
    model,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done,
    send: (text) => {
      const start =
        text === "/clear"
          ? open()
              .then(() => call("thread/name/set", { threadId: thread, name: basename(host.cwd) }))
              .then(() => host.turnEnd())
          : text === "/compact"
            ? call("thread/compact/start", { threadId: thread })
            : call("turn/start", {
                threadId: thread,
                input: [{ type: "text", text, text_elements: [] }],
                approvalPolicy: POLICY[mode]?.approval,
                sandboxPolicy: POLICY[mode]?.policy,
                ...(model ? { model } : {}),
              })
      start.catch((err) => host.turnEnd(err instanceof Error ? err.message : String(err)))
    },
    interrupt: async () => (turn ? call("turn/interrupt", { threadId: thread, turnId: turn }) : undefined),
    setMode: async (want) => {
      mode = want
    },
    setModel: async (want) => {
      model = want
    },
    close: () => {
      child.kill()
    },
  }
}
