import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { basename } from "node:path"
import { createInterface } from "node:readline"
import { t } from "../../../i18n/index.ts"
import {
  ASK_DEFERRED,
  ASK_IN_WORDS,
  ASK_REPLIED,
  ASK_SAID,
  type HeadlessHost,
  type HeadlessMode,
  type HeadlessRunner,
  askSteps,
  outputTail,
} from "../../headless/live.ts"
import { openConversation } from "../../headless/reopen.ts"
import { planOf } from "../../headless/turn-progress.ts"
import { findCodexBinary } from "./binary.ts"
import { ASKING_POLICY, GROUP_POLICY, groupConfig } from "./group-policy.ts"
import { findRolloutFile } from "./session-files.ts"
import { toolOf } from "./tool-label.ts"

export interface CodexHeadlessArgs {
  readonly resume?: string
  readonly model?: string
  readonly effort?: string
  readonly mode: HeadlessMode
  readonly group?: true
  readonly asksFirst?: true
  readonly prompt?: string
}

const BYPASS = "--dangerously-bypass-approvals-and-sandbox"
export const ASKS_FIRST = "--asks-first"
const VALUE_FLAGS = new Set(["-m", "--model", "-c", "--config", "-a", "--ask-for-approval", "-s", "--sandbox", "-p"])

export function parseCodexHeadlessArgs(argv: readonly string[]): CodexHeadlessArgs {
  const words: string[] = []
  let model: string | undefined
  let effort: string | undefined
  let mode: HeadlessMode = "default"
  let group = false
  let asksFirst = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === "--group") group = true
    else if (arg === ASKS_FIRST) asksFirst = true
    else if (arg === BYPASS || arg === "--yolo") mode = "bypassPermissions"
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
    ...(group ? { mode: "default" as const, group: true as const } : { mode }),
    ...(asksFirst && !group ? { asksFirst: true as const } : {}),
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
  readonly header?: string
  readonly question: string
  readonly options: readonly { readonly label: string; readonly description: string }[] | null
}

export function createCodexNotifier(
  host: Pick<
    HeadlessHost,
    "turnStart" | "stream" | "tool" | "settle" | "turnEnd" | "note" | "compacting" | "compacted"
  > &
    Partial<Pick<HeadlessHost, "output" | "keep" | "moved" | "plan">>,
  hooks?: {
    readonly onTurn?: (turnId: string) => void
    readonly onModel?: (model: string) => void
    readonly onReply?: () => void
    readonly onHeard?: (clientId: string) => void
    readonly onWriting?: (writing: boolean) => void
    readonly onEnded?: (interrupted: boolean) => void
  },
): (method: string, params: Record<string, unknown>) => void {
  let compacting = false
  const tools = new Map<string, { label: string; output: string }>()
  let active = ""
  let turn: string | undefined
  let failure: string | undefined
  return (method, params) => {
    const item = (params.item ?? {}) as Json
    const id = String(item.id ?? params.itemId ?? "")
    const current = params.turn as Json | undefined
    const turnId = params.turnId ?? current?.id
    if (method !== "turn/started" && turn !== undefined && turnId && turnId !== turn) return
    if (turnId && method !== "turn/started") host.moved?.()
    if (method === "turn/started") {
      tools.clear()
      active = ""
      turn = String(turnId ?? "")
      failure = undefined
      hooks?.onTurn?.(turn)
      const turnModel = current?.model ?? params.model
      if (typeof turnModel === "string" && turnModel) hooks?.onModel?.(turnModel)
      host.turnStart()
    } else if (method === "item/agentMessage/delta") host.stream(String(params.delta ?? ""))
    else if (method === "item/started") {
      if (item.type === "reasoning" || item.type === "agentMessage") hooks?.onReply?.()
      if (item.type === "userMessage" && typeof item.clientId === "string") hooks?.onHeard?.(item.clientId)
      if (item.type === "agentMessage") hooks?.onWriting?.(true)
      if (item.type === "contextCompaction") {
        compacting = true
        host.compacting(true)
      } else {
        if (item.type === "reasoning") host.moved?.("thinking")
        const label = toolOf(item)
        if (label) {
          tools.set(id, { label, output: "" })
          active = id
          host.tool(label, id)
        }
      }
    } else if (method.startsWith("item/reasoning/")) host.moved?.("thinking")
    else if (method === "turn/plan/updated") {
      const steps = Array.isArray(params.plan) ? (params.plan as { status?: unknown }[]) : []
      host.plan?.(planOf(steps.map((step) => step.status)))
    } else if (method === "item/commandExecution/outputDelta" || method === "item/fileChange/outputDelta") {
      const tool = tools.get(id)
      if (!tool) return
      tool.output = outputTail(tool.output + String(params.delta ?? ""))
      if (id === active) host.output?.(tool.output)
    } else if (method === "item/completed") {
      if (item.type === "contextCompaction") {
        compacting = false
        host.compacted()
      } else if (item.type === "reasoning") {
        if (!active) host.moved?.("preparing")
      } else if (item.type === "agentMessage" && typeof item.text === "string") {
        hooks?.onWriting?.(false)
        host.settle(item.text)
        if (Array.isArray(item.questions))
          for (const [n, q] of (item.questions as { title?: unknown; options?: unknown }[]).entries())
            host.keep?.({
              id: `${id}:${n}`,
              title: String(q.title ?? ""),
              body: [],
              question: true,
              options: (Array.isArray(q.options) ? q.options : []).map((label, k) => ({
                key: String(k),
                label: String(label),
              })),
            })
      } else if (tools.delete(id) && id === active) {
        active = [...tools.keys()].at(-1) ?? ""
        const previous = tools.get(active)
        host.tool(previous?.label ?? null, active)
        if (previous?.output) host.output?.(previous.output)
      }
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
      hooks?.onWriting?.(false)
      tools.clear()
      turn = ""
      host.turnEnd(
        done.error?.message || failure || (done.status === "failed" ? t("gates.decision.failed") : undefined),
      )
      hooks?.onEnded?.(done.status === "interrupted")
    } else if (method === "error") {
      const message = String((params.error as Json | undefined)?.message ?? t("gates.decision.failed"))
      if (params.willRetry === false) failure = message
      host.note(message)
    }
  }
}

export async function askQuestions(
  host: Pick<HeadlessHost, "ask" | "keep">,
  id: string,
  questions: readonly Question[],
): Promise<Json> {
  const keys = await askSteps(
    host,
    id,
    questions.map((q) => ({
      label: q.header,
      title: q.question,
      options: [
        ...(q.options ?? []).map((o, n) => ({
          key: String(n),
          label: o.label,
          ...(o.description ? { detail: o.description } : {}),
        })),
        { key: "deny", label: t("gates.decision.skip") },
      ],
    })),
    (key) => key === ASK_REPLIED || key === ASK_SAID,
  )
  const answers: Record<string, { answers: string[] }> = {}
  const said = keys.includes(ASK_SAID)
  const deferred = said || keys.includes(ASK_REPLIED)
  for (const [i, q] of questions.entries()) {
    const picked = q.options?.[Number(keys[i])]
    const left = keys[i] === ASK_REPLIED || keys[i] === ASK_SAID || (deferred && keys[i] === undefined)
    answers[q.id] = { answers: picked ? [picked.label] : left ? [said ? ASK_IN_WORDS : ASK_DEFERRED] : [] }
  }
  return { answers }
}

export async function approveCodex(host: Pick<HeadlessHost, "ask">, method: string, params: Json): Promise<Json> {
  const permissions = method === "item/permissions/requestApproval"
  const command = method === "item/commandExecution/requestApproval"
  const choices = Array.isArray(params.availableDecisions) ? params.availableDecisions : null
  const allowed = (key: string) => !choices || choices.includes(key)
  const body = [
    params.command,
    params.grantRoot,
    params.cwd,
    params.reason,
    params.permissions,
    params.additionalPermissions,
    params.networkApprovalContext,
  ]
    .filter(Boolean)
    .map((value) => (typeof value === "string" ? value : JSON.stringify(value)))
  const key = await host.ask({
    id: String(params.approvalId ?? params.itemId),
    title: permissions
      ? t("gates.decision.permissions")
      : command
        ? t("gates.decision.run")
        : t("gates.decision.files"),
    body,
    options: [
      ...(allowed("accept") ? [{ key: "allow", label: t("gates.decision.allow") }] : []),
      ...(!permissions && allowed("acceptForSession") ? [{ key: "always", label: t("gates.decision.session") }] : []),
      { key: "deny", label: t("gates.decision.deny") },
    ],
  })
  if (permissions) return { permissions: key === "allow" ? params.permissions : {}, scope: "turn" }
  if (key === "allow" && allowed("accept")) return { decision: "accept" }
  if (key === "always" && allowed("acceptForSession")) return { decision: "acceptForSession" }
  return { decision: allowed("decline") ? "decline" : "cancel" }
}

interface CodexSessionState {
  readonly group: boolean
  readonly asksFirst: boolean
  mode: HeadlessMode
  model: string | null
  thread: string
  turn: string
  unanswered: boolean
  written: PromiseWithResolvers<void> | null
  readonly unheard: Map<string, { readonly text: string; readonly id?: string }>
}

function createCodexRpc(child: ReturnType<typeof spawn>) {
  let next = 1
  const waiting = new Map<number, { resolve: (value: Json) => void; reject: (err: Error) => void }>()
  const write = (message: Json): void => void child.stdin!.write(`${JSON.stringify(message)}\n`)
  const call = (method: string, params: Json): Promise<Json> =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      write({ id, method, params })
    })
  const settle = (message: Json): void => {
    const pending = waiting.get(Number(message.id))
    waiting.delete(Number(message.id))
    const error = message.error as { message?: string } | undefined
    if (error) pending?.reject(new Error(error.message ?? "codex app-server error"))
    else pending?.resolve((message.result ?? {}) as Json)
  }
  return { write, call, settle }
}

async function serveCodexRequest(
  write: (message: Json) => void,
  host: HeadlessHost,
  state: CodexSessionState,
  id: unknown,
  method: string,
  params: Json,
): Promise<void> {
  try {
    if ((params.threadId && params.threadId !== state.thread) || (params.turnId && params.turnId !== state.turn)) {
      write({ id, error: { code: -32600, message: "Inactive turn" } })
      return
    }
    if (state.group) {
      write({ id, error: { code: -32601, message: "A group reply cannot ask for anything" } })
      return
    }
    const result =
      method === "item/tool/requestUserInput"
        ? await askQuestions(host, String(id), params.questions as Question[])
        : method === "item/commandExecution/requestApproval" ||
            method === "item/fileChange/requestApproval" ||
            method === "item/permissions/requestApproval"
          ? await approveCodex(host, method, { ...params, approvalId: String(id) })
          : null
    if (result) write({ id, result })
    else write({ id, error: { code: -32601, message: `Rove does not answer ${method}` } })
  } catch (err) {
    write({ id, error: { code: -32603, message: err instanceof Error ? err.message : String(err) } })
  }
}

function refreshCodexModels(call: (method: string, params: Json) => Promise<Json>, host: HeadlessHost): void {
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
}

function wireCodexStdout(
  child: ReturnType<typeof spawn>,
  rpc: ReturnType<typeof createCodexRpc>,
  host: HeadlessHost,
  state: CodexSessionState,
  answer: (texts: readonly string[]) => void,
): void {
  let pendingRequest = Promise.resolve()
  const notify = createCodexNotifier(host, {
    onTurn: (id) => {
      state.turn = id
      if (id === "") for (const one of state.unheard.values()) if (one.id) host.unread(one.id)
    },
    onHeard: (clientId) => {
      const one = state.unheard.get(clientId)
      if (!one) return
      state.unheard.delete(clientId)
      state.unanswered = true
      if (one.id) host.read(one.id)
    },
    onModel: (nextModel) => {
      if (nextModel === state.model) return
      state.model = nextModel
      host.update({ model: state.model })
    },
    onReply: () => {
      state.unanswered = false
    },
    onWriting: (writing) => {
      if (writing) state.written ??= Promise.withResolvers<void>()
      else {
        state.written?.resolve()
        state.written = null
      }
    },
    onEnded: (interrupted) => {
      const lost = [...state.unheard.values()].flatMap((one) => (one.id ? [] : [one.text]))
      state.unheard.clear()
      if (lost.length > 0 || (interrupted && state.unanswered)) answer(lost)
      state.unanswered = false
    },
  })
  createInterface({ input: child.stdout! }).on("line", (line) => {
    let message: Json
    try {
      message = JSON.parse(line) as Json
    } catch {
      return
    }
    const method = typeof message.method === "string" ? message.method : null
    const params = (message.params ?? {}) as Json
    if (method && message.id === undefined && params.threadId && state.thread && params.threadId !== state.thread)
      return
    if (method && message.id !== undefined) {
      pendingRequest = pendingRequest.then(() => serveCodexRequest(rpc.write, host, state, message.id, method, params))
    } else if (method) notify(method, params)
    else rpc.settle(message)
  })
}

export const runCodexHeadless: HeadlessRunner = async (argv, host) => {
  const args = parseCodexHeadlessArgs(argv)
  let effort = args.effort
  const child = spawn(await findCodexBinary(), ["app-server", "--enable", "default_mode_request_user_input"], {
    cwd: host.cwd,
    stdio: ["pipe", "pipe", "pipe"],
  })
  createInterface({ input: child.stderr }).on("line", (line) => {
    if (/\b(ERROR|WARN)\b/.test(line)) host.note(line.slice(0, 300))
  })
  const rpc = createCodexRpc(child)
  const state: CodexSessionState = {
    group: args.group === true,
    asksFirst: args.asksFirst === true,
    mode: args.mode,
    model: args.model ?? null,
    thread: "",
    turn: "",
    unanswered: false,
    written: null,
    unheard: new Map(),
  }
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject)
    child.on("exit", (code) => (code ? reject(new Error(`codex app-server exited with code ${code}`)) : resolve()))
  })
  wireCodexStdout(child, rpc, host, state, (texts) => void startTurn(texts.flatMap(textInput)).catch(() => {}))
  const orKill = <T>(step: Promise<T>): Promise<T> =>
    step.catch((err) => {
      child.kill()
      throw err
    })

  await orKill(
    rpc.call("initialize", { clientInfo: { name: "rove", title: "Rove", version: "1" }, capabilities: null }),
  )
  rpc.write({ method: "initialized" })
  refreshCodexModels(rpc.call, host)
  const policy = () =>
    state.group ? GROUP_POLICY : state.asksFirst && state.mode === "default" ? ASKING_POLICY : POLICY[state.mode]
  const textInput = (text: string) => [{ type: "text", text, text_elements: [] }]
  const startTurn = (input: readonly Json[]): Promise<Json> =>
    rpc.call("turn/start", {
      threadId: state.thread,
      input,
      approvalPolicy: policy()?.approval,
      sandboxPolicy: policy()?.policy,
      ...(state.model ? { model: state.model } : {}),
      ...(effort ? { effort } : {}),
    })
  const config = {
    ...(args.effort ? { model_reasoning_effort: args.effort } : {}),
    ...(state.group ? await orKill(groupConfig(rpc.call, host.cwd)) : {}),
  }
  const open = async (resume?: string): Promise<void> => {
    const reply = await rpc.call(resume ? "thread/resume" : "thread/start", {
      cwd: host.cwd,
      approvalPolicy: policy()?.approval,
      sandbox: policy()?.sandbox,
      ...(state.model ? { model: state.model } : {}),
      ...(Object.keys(config).length > 0 ? { config } : {}),
      ...(resume ? { threadId: resume } : {}),
    })
    state.thread = String((reply.thread as Json | undefined)?.id ?? "")
    if (typeof reply.model === "string" && reply.model) {
      state.model = reply.model
      host.update({ model: state.model })
    }
    host.session(state.thread)
  }
  await orKill(openConversation(host, open, args.resume, async (id) => (await findRolloutFile(id)) ?? null))

  const held = new Set<string>()
  const steer = async (text: string, id?: string): Promise<void> => {
    if (state.written) {
      if (id) held.add(id)
      await state.written.promise
      if (id && !held.delete(id)) return
    }
    if (!state.turn) throw new Error("no running turn")
    const clientUserMessageId = id ?? randomUUID()
    state.unheard.set(clientUserMessageId, { text, ...(id ? { id } : {}) })
    try {
      const turn = { threadId: state.thread, expectedTurnId: state.turn }
      await rpc.call("turn/steer", { ...turn, clientUserMessageId, input: textInput(text) })
    } catch (err) {
      state.unheard.delete(clientUserMessageId)
      throw err
    }
  }

  return {
    mode: state.mode,
    model: state.model,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done,
    send: (text) => {
      const start =
        text === "/clear"
          ? open()
              .then(() => rpc.call("thread/name/set", { threadId: state.thread, name: basename(host.cwd) }))
              .then(() => host.turnEnd())
          : text === "/compact"
            ? rpc.call("thread/compact/start", { threadId: state.thread })
            : steer(text).catch(() => startTurn(textInput(text)))
      start.catch((err) => host.turnEnd(err instanceof Error ? err.message : String(err)))
    },
    steer: (text, id) =>
      steer(text, id).then(
        () => true,
        () => false,
      ),
    steersInto: "now",
    unsteer: async (id) => held.delete(id),
    interrupt: async () =>
      state.turn ? rpc.call("turn/interrupt", { threadId: state.thread, turnId: state.turn }) : undefined,
    setMode: async (want) => {
      if (!state.group) state.mode = want
    },
    setModel: async (want) => {
      state.model = want
    },
    setEffort: (want) => {
      effort = want
    },
    close: () => {
      child.kill()
    },
  }
}
