import { type ChildProcess, spawn } from "node:child_process"
import { compareSemver } from "../../../version.ts"
import {
  type HeadlessHost,
  type HeadlessMode,
  type HeadlessRunner,
  type HeadlessSession,
  toolLabel,
} from "../../headless/live.ts"
import { openConversation } from "../../headless/reopen.ts"
import { planOf } from "../../headless/turn-progress.ts"
import { ANSWER_AFTER_STOP, antigravityHistoryReader, writtenCallId } from "../antigravity-local/history.ts"
import { antigravityCall } from "../antigravity-local/tool-call.ts"
import { pickAutoApproveOption } from "./bridge-runner.ts"
import { AcpClient } from "./client.ts"
import {
  type AcpHeadlessState,
  ENGINE_NOTICE,
  NEXT_STEP_MS,
  REST_MS,
  endTurnAfter,
  noticed,
  settleReply,
  stepEnded,
  stir,
  toolDone,
} from "./open-turn.ts"
import { type AcpNewSessionResult, type AcpPromptResult, type AcpSessionUpdate, extractAcpText } from "./protocol.ts"
import { type Asked, answerAsked, askedIn } from "./question.ts"

export interface AcpHeadlessArgs {
  readonly resume?: string
  readonly model?: string
  readonly mode: HeadlessMode
  readonly group?: true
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
  let group = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === "--group") group = true
    else if (arg === BYPASS) mode = "bypassPermissions"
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
    ...(group ? { mode: "default" as const, group: true as const } : { mode }),
    ...(text ? { prompt: text } : {}),
  }
}

const acpMode = (mode: HeadlessMode): string =>
  mode === "acceptEdits" ? "accept-edits" : mode === "bypassPermissions" ? "auto" : mode

function wrote(update: AcpSessionUpdate, state: AcpHeadlessState, host: HeadlessHost): void {
  stir(state, host)
  state.midStep = true
  if (update.messageId === undefined || update.messageId === state.step) return
  state.step = update.messageId
  state.unanswered = false
  settleReply(state, host)
}

function ranTool(id: string, state: AcpHeadlessState, host: HeadlessHost): void {
  stir(state, host)
  if (!state.midStep && state.openTools.size === 0) state.unanswered = false
  settleReply(state, host)
  state.midStep = false
  state.openTools.add(id)
}

function acpToolLine(update: AcpSessionUpdate): string {
  const call = antigravityCall(String(update.name ?? ""), update.rawInput ?? update.args)
  const line = toolLabel(call.name, call.input)
  return line === call.name ? String(update.title ?? update.name ?? "tool") : line
}

function createAcpHeadlessClient(child: ChildProcess, state: AcpHeadlessState, host: HeadlessHost): AcpClient {
  const client: AcpClient = new AcpClient(child.stdout!, child.stdin!, {
    onUpdate: (_sid, update) => {
      if (state.replaying) return
      const kind = update.sessionUpdate
      const repeatsTheCard = state.asked !== null && update.messageId === undefined
      if (kind === "agent_message_chunk") {
        if (repeatsTheCard) return
        wrote(update, state, host)
        const text = extractAcpText(update.content)
        state.reply += text
        if (!ENGINE_NOTICE.test(state.reply)) host.stream(text)
        noticed(text, state, host)
      } else if (kind === "agent_thought_chunk") {
        wrote(update, state, host)
        host.moved("thinking")
      } else if (kind === "plan") {
        const steps = Array.isArray(update.entries) ? (update.entries as { status?: unknown }[]) : []
        host.plan(planOf(steps.map((step) => step.status)))
      } else if (kind === "tool_call" || kind === "tool_call_update") {
        const id = String(update.toolCallId ?? "")
        if (update.name === "ask_question") {
          if (!state.tools.has(id)) state.asked = askedIn(update)
          state.tools.add(id)
        } else if (kind === "tool_call" && !state.tools.has(id)) {
          state.tools.add(id)
          ranTool(id, state, host)
          host.tool(acpToolLine(update))
        } else if (update.status === "completed" || update.status === "failed") {
          toolDone(id, state, host)
          host.tool(null)
        }
      } else if (kind === "usage_update") {
        stepEnded(update, state, host)
      } else if (kind === "current_mode_update" && state.group) {
        if (update.currentModeId !== "default" && !state.blocked) {
          state.blocked = `the agent switched to "${String(update.currentModeId)}", which a group reply may not run in`
          void client.cancel(state.session)
        }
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
      if (state.group) return { outcome: "cancelled" }
      if (state.mode === "bypassPermissions") return pickAutoApproveOption(params.options)
      stir(state, host)
      const asked = host.ask({
        id: String(params.toolCall?.toolCallId ?? Date.now()),
        title: params.toolCall?.title ?? params.toolCall?.name ?? "Allow this?",
        body: [],
        options: params.options.map((o) => ({ key: o.optionId, label: o.name })),
      })
      state.permission = asked
      const key = await asked.finally(() => {
        if (state.permission === asked) state.permission = null
      })
      return params.options.some((o) => o.optionId === key)
        ? { outcome: "selected", optionId: key }
        : { outcome: "cancelled" }
    },
  })
  return client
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
  const setMode = client.request("session/set_mode", { sessionId: state.session, modeId: acpMode(state.mode) })
  if (state.group) {
    const set = await setMode.then(
      () => true,
      () => false,
    )
    if (!set && opened?.modes?.currentModeId !== "default")
      throw new Error("A group reply needs the agent in its default, ask-first mode, and it could not be confirmed")
  } else await setMode.catch(() => {})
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

export interface AcpHeadlessOptions {
  readonly steersSince?: string
}

const isVersion = (version: string | undefined): version is string => /^\d+\.\d+\.\d+/.test(version ?? "")

interface AcpPrompts {
  running(): boolean
  prompt(text: string): Promise<AcpPromptResult>
  steer(text: string): Promise<boolean>
}

function acpPrompts(client: AcpClient, state: AcpHeadlessState, host: HeadlessHost): AcpPrompts {
  let running: Promise<AcpPromptResult> | null = null
  let steering: Promise<boolean> = Promise.resolve(true)
  const put = async (text: string): Promise<boolean> => {
    if (state.permission) {
      await state.permission
      await new Promise((resolve) => setImmediate(resolve))
    }
    const before = running
    if (!before) return false
    const waited = state.resting !== null || state.rested
    if (state.resting) clearTimeout(state.resting)
    state.resting = null
    const sent = client.prompt(state.session, text)
    running = sent
    const took = await Promise.race([before, sent]).then(
      () => true,
      () => false,
    )
    if (took) {
      state.unanswered = true
      state.joined = !waited
      state.rested = false
      if (state.failed) endTurnAfter(state, host, NEXT_STEP_MS)
    } else {
      if (running === sent) running = before
      if (waited && !state.rested) endTurnAfter(state, host, REST_MS)
    }
    return took
  }
  return {
    running: () => running !== null,
    async prompt(text) {
      let last = client.prompt(state.session, text)
      running = last
      try {
        for (;;) {
          const result = await last
          if (running === last) return result
          state.asked = null
          last = running
        }
      } finally {
        running = null
      }
    },
    steer: (text) => {
      steering = steering.then(() => put(text))
      return steering
    },
  }
}

async function runAcpHeadless(
  command: readonly string[],
  options: AcpHeadlessOptions,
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
    group: args.group === true,
    mode: args.mode,
    model: args.model ?? null,
    session: "",
    replaying: false,
    asked: null,
    stopped: false,
    tools: new Set<string>(),
    openTools: new Set<string>(),
    background: new Set<string>(),
    reply: "",
    step: undefined,
    midStep: false,
    unanswered: false,
    permission: null,
    resting: null,
    rested: false,
    joined: false,
    failed: false,
    cancel: () => client.cancel(state.session),
  }
  const client = createAcpHeadlessClient(child, state, host)
  child.stderr.resume()

  let steers = false
  try {
    const { agentInfo } = await client.initialize()
    const { steersSince } = options
    steers =
      !state.group &&
      steersSince !== undefined &&
      isVersion(agentInfo?.version) &&
      compareSemver(agentInfo.version, steersSince) >= 0
    await openConversation(
      host,
      (resume) => openAcpSession(client, state, host, resume),
      args.resume,
      async (id) => antigravityHistoryReader().transcriptPath(id, host.cwd),
    )
  } catch (err) {
    client.close()
    child.kill()
    throw err
  }

  const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))
  const prompts = acpPrompts(client, state, host)
  const queue: string[] = []
  let active = false
  let closed = false

  const runTurn = async (text: string): Promise<void> => {
    state.asked = null
    state.stopped = false
    state.reply = ""
    state.openTools.clear()
    state.unanswered = false
    state.joined = false
    state.failed = false
    state.background = new Set()
    let failure: string | undefined
    let stopReason: string | undefined
    const one = async (promptText: string): Promise<void> => {
      if (state.blocked) throw new Error(state.blocked)
      const result = await prompts.prompt(promptText)
      stopReason = result.stopReason
      if (state.blocked) throw new Error(state.blocked)
      const failed = ENGINE_NOTICE.exec(state.reply)
      if (!failed) settleReply(state, host)
      else {
        const said = state.reply.slice(0, failed.index)
        if (said.trim()) host.settle(said)
        throw new Error(failed[1])
      }
    }
    try {
      if (text === "/clear") {
        await openAcpSession(client, state, host)
        stopReason = "end_turn"
      } else await one(text)
      const open = (): Asked | null => state.asked
      for (let asked = open(); asked; asked = open()) {
        if (state.resting) clearTimeout(state.resting)
        state.resting = null
        const id = (await writtenCallId(state.session, asked)) ?? asked.id
        const answer = await answerAsked(host, { ...asked, id }, () =>
          queue[0]?.startsWith("/") ? undefined : queue.shift(),
        )
        state.asked = null
        if (state.stopped || queue[0]?.startsWith("/")) break
        state.reply = ""
        const answered = one(answer)
        host.tool(null)
        await answered
      }
    } catch (err) {
      failure = messageOf(err)
    }
    const owed = !state.failed && state.unanswered && stopReason === "cancelled"
    if (state.resting) clearTimeout(state.resting)
    state.resting = null
    const error = failure ?? (stopReason === "refusal" ? "refused" : undefined)
    if (!state.rested || error) host.turnEnd(error)
    state.rested = false
    host.update({ background: false })
    if (owed && queue.length === 0) queue.push(ANSWER_AFTER_STOP)
  }
  const pump = (): void => {
    if (closed || active) return
    const next = queue.shift()
    if (next === undefined) return
    active = true
    host.turnStart()
    void runTurn(next).finally(() => {
      active = false
      if (!closed) pump()
    })
  }
  const enqueue = (text: string): void => {
    queue.push(text)
    pump()
  }
  const send = (text: string): void => {
    if (closed) return
    if (state.rested && text === "/clear") {
      enqueue(text)
      client.cancel(state.session)
      return
    }
    if (state.rested && text.startsWith("/")) {
      void prompts.steer(text).then((took) => {
        if (took) endTurnAfter(state, host, text === "/compact" ? REST_MS : NEXT_STEP_MS)
        else enqueue(text)
      })
      return
    }
    if (steers && prompts.running() && !text.startsWith("/"))
      void prompts.steer(text).then((took) => took || enqueue(text))
    else enqueue(text)
  }

  return {
    mode: state.mode,
    model: state.model,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done,
    send,
    ...(steers
      ? {
          steer: async (text: string, id: string) => {
            const took = await prompts.steer(text)
            if (took) host.read(id)
            return took
          },
          steersInto: "now" as const,
        }
      : {}),
    interrupt: async () => {
      state.stopped = true
      client.cancel(state.session)
    },
    setMode: async (want) => {
      if (state.group) return
      await client.request("session/set_mode", { sessionId: state.session, modeId: acpMode(want) })
      state.mode = want
    },
    setModel: async (want) => {
      await client.setModel(state.session, want)
      state.model = want
    },
    close: () => {
      closed = true
      if (state.resting) clearTimeout(state.resting)
      client.close()
      child.kill()
    },
  }
}

export function acpHeadless(command: readonly string[], options: AcpHeadlessOptions = {}): HeadlessRunner {
  return (argv, host) => runAcpHeadless(command, options, argv, host)
}
