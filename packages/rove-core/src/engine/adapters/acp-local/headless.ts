import { type ChildProcess, spawn } from "node:child_process"
import type { HeadlessAsk, HeadlessHost, HeadlessMode, HeadlessRunner, HeadlessSession } from "../../headless/live.ts"
import { pickAutoApproveOption } from "./bridge-runner.ts"
import { AcpClient } from "./client.ts"
import { type AcpNewSessionResult, type AcpSessionUpdate, extractAcpText } from "./protocol.ts"

export interface AcpHeadlessArgs {
  readonly resume?: string
  readonly model?: string
  readonly mode: HeadlessMode
  readonly prompt?: string
}

const BYPASS = "--dangerously-skip-permissions"
const RESUME = new Set(["--conversation", "-r", "--resume"])
const PROMPT = new Set(["-i", "-p", "--prompt"])

export function parseAcpHeadlessArgs(argv: readonly string[]): AcpHeadlessArgs {
  const words: string[] = []
  let resume: string | undefined
  let model: string | undefined
  let prompt: string | undefined
  let mode: HeadlessMode = "default"
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === BYPASS) mode = "bypassPermissions"
    else if (RESUME.has(arg)) resume = argv[++i]
    else if (arg === "--model" || arg === "-m") model = argv[++i]
    else if (PROMPT.has(arg)) prompt = argv[++i]
    else if (arg === "--effort") i++
    else if (!arg.startsWith("-")) words.push(arg)
  }
  const text = prompt ?? (words.length > 0 ? words.join(" ") : undefined)
  return {
    ...(resume ? { resume } : {}),
    ...(model ? { model } : {}),
    mode,
    ...(text ? { prompt: text } : {}),
  }
}

const acpMode = (mode: HeadlessMode): string =>
  mode === "acceptEdits" ? "accept-edits" : mode === "bypassPermissions" ? "auto" : mode

interface Question {
  readonly question?: string
  readonly options?: readonly unknown[]
}

function questionsOf(update: AcpSessionUpdate): readonly Question[] {
  const input = (update.rawInput ?? update.args) as { questions?: unknown } | undefined
  return Array.isArray(input?.questions) ? (input.questions as Question[]) : []
}

const optionLabel = (option: unknown): string =>
  typeof option === "string" ? option : String((option as { label?: unknown } | null)?.label ?? "")

interface AcpHeadlessState {
  mode: HeadlessMode
  model: string | null
  session: string
  replaying: boolean
  asked: readonly Question[]
  readonly tools: Set<string>
  reply: string
}

function createAcpHeadlessClient(child: ChildProcess, state: AcpHeadlessState, host: HeadlessHost): AcpClient {
  return new AcpClient(child.stdout!, child.stdin!, {
    onUpdate: (_sid, update) => {
      if (state.replaying) return
      const kind = update.sessionUpdate
      if (kind === "agent_message_chunk") {
        const text = extractAcpText(update.content)
        state.reply += text
        host.stream(text)
      } else if (kind === "tool_call" || kind === "tool_call_update") {
        const id = String(update.toolCallId ?? "")
        if (update.name === "ask_question") {
          if (!state.tools.has(id)) state.asked = questionsOf(update)
          state.tools.add(id)
        } else if (kind === "tool_call" && !state.tools.has(id)) {
          state.tools.add(id)
          host.tool(String(update.title ?? update.name ?? "tool"))
        } else if (update.status === "completed" || update.status === "failed") host.tool(null)
      } else if (kind === "current_mode_update" && state.mode !== "bypassPermissions") {
        const id = String(update.currentModeId ?? "")
        const back = id === "accept-edits" ? "acceptEdits" : id
        if (["default", "acceptEdits", "auto", "plan"].includes(back)) {
          state.mode = back as HeadlessMode
          host.update({ mode: state.mode })
        }
      } else if (kind === "current_model_update") {
        const next =
          typeof update.currentModelId === "string"
            ? update.currentModelId
            : typeof update.modelId === "string"
              ? update.modelId
              : ""
        if (next && next !== state.model) {
          state.model = next
          host.update({ model: state.model })
        }
      }
    },
    onPermissionRequest: async (params) => {
      if (state.mode === "bypassPermissions") return pickAutoApproveOption(params.options)
      const key = await host.ask({
        id: String(params.toolCall?.toolCallId ?? Date.now()),
        title: params.toolCall?.title ?? params.toolCall?.name ?? "Allow this?",
        body: [],
        options: params.options.map((o) => ({ key: o.optionId, label: o.name })),
      })
      return params.options.some((o) => o.optionId === key)
        ? { outcome: "selected", optionId: key }
        : { outcome: "cancelled" }
    },
  })
}

function syncAcpModels(res: AcpNewSessionResult | undefined, state: AcpHeadlessState, host: HeadlessHost): void {
  const available = res?.models?.availableModels ?? []
  const models = available
    .filter((m) => typeof m.modelId === "string" && m.modelId)
    .map((m) => ({ id: m.modelId, ...(m.name ? { label: m.name } : {}) }))
  if (!state.model && typeof res?.models?.currentModelId === "string" && res.models.currentModelId)
    state.model = res.models.currentModelId
  if (models.length > 0 || state.model)
    host.update({ ...(models.length > 0 ? { models } : {}), ...(state.model ? { model: state.model } : {}) })
}

async function openAcpSession(
  client: AcpClient,
  state: AcpHeadlessState,
  host: HeadlessHost,
  resume?: string,
): Promise<void> {
  let opened: AcpNewSessionResult | undefined
  if (resume) {
    state.replaying = true
    try {
      opened = await client.loadSession(resume, host.cwd)
    } finally {
      state.replaying = false
    }
    state.session = resume
  } else {
    opened = await client.newSession(host.cwd)
    state.session = opened.sessionId
  }
  host.session(state.session)
  syncAcpModels(opened, state, host)
  await client.request("session/set_mode", { sessionId: state.session, modeId: acpMode(state.mode) }).catch(() => {})
  if (state.model && state.model !== opened?.models?.currentModelId) {
    const want = state.model
    try {
      await client.setModel(state.session, want)
      host.update({ model: want, modelError: null })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      state.model = opened?.models?.currentModelId ?? null
      host.note(`model "${want}" not applied: ${msg}`)
      host.update({
        ...(state.model ? { model: state.model } : {}),
        modelError: `Model "${want}" is not available: ${msg}`,
      })
    }
  }
}

function askAcpQuestion(host: HeadlessHost, questions: readonly Question[], send: (text: string) => void): void {
  const [q] = questions
  if (!q) return
  const labels = (q.options ?? []).map(optionLabel).filter(Boolean)
  const card: HeadlessAsk = {
    id: `ask-${Date.now()}`,
    title: String(q.question ?? ""),
    body: [],
    options: [...labels.map((label, n) => ({ key: String(n), label })), { key: "deny", label: "Skip" }],
  }
  void host.ask(card).then((key) => {
    const label = labels[Number(key)]
    if (label) send(label)
  })
}

async function runAcpHeadless(
  command: readonly string[],
  argv: readonly string[],
  host: HeadlessHost,
): Promise<HeadlessSession> {
  const args = parseAcpHeadlessArgs(argv)
  const [bin = "", ...rest] = command
  const child = spawn(bin, rest, { cwd: host.cwd, stdio: ["pipe", "pipe", "pipe"] })
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject)
    child.on("exit", (code) => (code ? reject(new Error(`${bin} exited with code ${code}`)) : resolve()))
  })
  const state: AcpHeadlessState = {
    mode: args.mode,
    model: args.model ?? null,
    session: "",
    replaying: false,
    asked: [],
    tools: new Set<string>(),
    reply: "",
  }
  const client = createAcpHeadlessClient(child, state, host)
  child.stderr.resume()

  await client.initialize()
  await openAcpSession(client, state, host, args.resume).catch(async (err) => {
    if (!args.resume) throw err
    host.note(`could not resume ${args.resume}: ${err instanceof Error ? err.message : String(err)}`)
    await openAcpSession(client, state, host)
  })

  const send = (text: string): void => {
    host.turnStart()
    state.asked = []
    state.reply = ""
    const turn =
      text === "/clear"
        ? openAcpSession(client, state, host).then(() => ({ stopReason: "end_turn" }))
        : client.prompt(state.session, text).then((result) => {
            host.settle(state.reply)
            return result
          })
    turn.then(
      (result) => {
        host.turnEnd(result.stopReason === "refusal" ? "refused" : undefined)
        if (state.asked.length > 0) askAcpQuestion(host, state.asked, send)
      },
      (err) => host.turnEnd(err instanceof Error ? err.message : String(err)),
    )
  }

  return {
    mode: state.mode,
    model: state.model,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done,
    send,
    interrupt: async () => client.cancel(state.session),
    setMode: async (want) => {
      await client.request("session/set_mode", { sessionId: state.session, modeId: acpMode(want) })
      state.mode = want
    },
    setModel: async (want) => {
      await client.setModel(state.session, want)
      state.model = want
    },
    close: () => {
      client.close()
      child.kill()
    },
  }
}

export function acpHeadless(command: readonly string[]): HeadlessRunner {
  return (argv, host) => runAcpHeadless(command, argv, host)
}
