import { type CanUseTool, type Options, type PermissionMode, query } from "@anthropic-ai/claude-agent-sdk"
import { botEndpointEnv } from "../../bots/endpoint.ts"
import { listBots } from "../../bots/store.ts"
import {
  APPROVAL_DEFERRED,
  ASK_DEFERRED,
  ASK_IN_WORDS,
  ASK_REPLIED,
  ASK_SAID,
  HEADLESS_MODES,
  type HeadlessHost,
  type HeadlessMode,
  type HeadlessModel,
  type HeadlessRunner,
  type HeadlessSession,
  askSteps,
  toolLabel,
} from "../headless/live.ts"
import { claudeArgvForBot, magpieChildEnv } from "../magpie-bot.ts"
import { findClaudeBinary } from "./binary.ts"
import { findRunningCommandOutputFile, readFileTail } from "./task-output.ts"

export interface ClaudeHeadlessArgs {
  readonly resume?: string
  readonly sessionId?: string
  readonly model?: string
  readonly effort?: string
  readonly judge?: boolean
  readonly group?: boolean
  readonly mode?: HeadlessMode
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
const OUTPUT_POLL_MS = 1000
const isMode = (value: string | undefined): value is HeadlessMode => HEADLESS_MODES.includes(value as HeadlessMode)

export function parseClaudeHeadlessArgs(argv: readonly string[]): ClaudeHeadlessArgs {
  const values = new Map<string, string>()
  const addDirs: string[] = []
  const words: string[] = []
  let bypass = false
  let judge = false
  let group = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === "--dangerously-skip-permissions") bypass = true
    else if (arg === "--judge") judge = true
    else if (arg === "--group") group = true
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
    ...(judge ? { judge } : {}),
    ...(group ? { group } : {}),
    ...(mode ? { mode } : {}),
    addDirs,
    ...(words.length > 0 ? { prompt: words.join(" ") } : {}),
  }
}

interface Question {
  readonly header?: string
  readonly question: string
  readonly options: readonly { readonly label: string; readonly description?: string }[]
}

type SdkMessage = {
  type: string
  subtype?: string
  status?: string | null
  compact_result?: string
  compact_error?: string
  parent_tool_use_id?: string | null
  permissionMode?: HeadlessMode
  model?: string
  session_id?: string
  task_id?: string
  task_type?: string
  is_backgrounded?: boolean
  event?: { type: string; delta?: { type: string; text?: string } }
  message?: { content?: unknown; model?: string }
  is_error?: boolean
  result?: string
  errors?: readonly string[]
}

export function handleClaudeSystemMessage(
  m: Pick<
    SdkMessage,
    "subtype" | "status" | "compact_result" | "compact_error" | "permissionMode" | "model" | "session_id"
  >,
  host: Pick<HeadlessHost, "session" | "update" | "compacting" | "compacted" | "note">,
): string | undefined {
  let model: string | undefined
  if (m.subtype === "init" && m.session_id) host.session(m.session_id)
  if (m.subtype === "init" && typeof m.model === "string" && m.model && !m.model.startsWith("<")) {
    model = m.model
    host.update({ model: m.model })
  }
  if ((m.subtype === "init" || m.subtype === "status") && isMode(m.permissionMode))
    host.update({ mode: m.permissionMode })
  if (m.subtype === "status" && "status" in m) {
    host.compacting(m.status === "compacting")
    if (m.compact_result === "failed" && typeof m.compact_error === "string" && m.compact_error)
      host.note(`compaction failed: ${m.compact_error}`)
  }
  if (m.subtype === "compact_boundary") host.compacted()
  return model
}

export interface ClaudeSupportedModel {
  readonly value: string
  readonly resolvedModel?: string
  readonly displayName?: string
  readonly description?: string
  readonly overflow?: boolean
}

export interface ClaudeModelsResolution {
  readonly models: readonly HeadlessModel[]
  readonly resolved?: string
  readonly unrecognized?: string
  readonly fallback?: string
}

const isKnownClaudeModel = (model: string, known: readonly ClaudeSupportedModel[]): boolean =>
  known.some((m) => m.value === model || m.resolvedModel === model)

export function resolveClaudeModels(
  list: readonly ClaudeSupportedModel[],
  currentModel: string | null,
  customEndpoint: boolean,
): ClaudeModelsResolution {
  const known = customEndpoint ? list : list.filter((m) => m.description !== "Custom model")
  const models = known
    .filter((m) => m.value !== "default" && !m.overflow)
    .map((m) => {
      const id = m.resolvedModel || m.value
      return { id, ...(m.displayName ? { label: m.displayName } : {}) }
    })
  const defaultModel = known.find((m) => m.value === "default")?.resolvedModel
  if (!currentModel) return { models, ...(defaultModel ? { resolved: defaultModel } : {}) }
  const match = known.find((m) => m.value === currentModel || m.resolvedModel === currentModel)
  if (match) return { models, ...(match.resolvedModel ? { resolved: match.resolvedModel } : {}) }
  if (!customEndpoint && known.length > 0)
    return { models, unrecognized: currentModel, ...(defaultModel ? { fallback: defaultModel } : {}) }
  return { models }
}

export const claudeLockedModes = (started: HeadlessMode | undefined): readonly HeadlessMode[] =>
  started === "bypassPermissions" ? [] : ["bypassPermissions"]

export interface ClaudeRoute {
  readonly env: Readonly<Record<string, string>>
  readonly models: readonly HeadlessModel[]
}

export const runClaudeHeadless: HeadlessRunner = (argv, host) => runClaudeWith(argv, host)

export async function runClaudeWith(
  given: readonly string[],
  host: HeadlessHost,
  route?: ClaudeRoute,
): Promise<HeadlessSession> {
  const argv = route ? given : claudeArgvForBot(given)
  const args = parseClaudeHeadlessArgs(argv)
  if (args.resume ?? args.sessionId) host.session((args.resume ?? args.sessionId) as string)

  const waiting: unknown[] = []
  let wake: (() => void) | null = null
  let closed = false
  async function* prompts(): AsyncGenerator<never> {
    while (!closed) {
      while (waiting.length > 0) yield waiting.shift() as never
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
  }

  const canUseTool: CanUseTool = async (name, input, o) => {
    const id = o.toolUseID
    if (name === "AskUserQuestion" && Array.isArray(input.questions)) {
      const questions = input.questions as Question[]
      const answers: Record<string, string> = {}
      const keys = await askSteps(
        host,
        id,
        questions.map((q) => ({
          label: q.header,
          title: q.question,
          options: q.options.map((option, n) => ({
            key: String(n),
            label: option.label,
            ...(option.description ? { detail: option.description } : {}),
          })),
        })),
        (key) => !/^\d+$/.test(key),
      )
      let dismissed = false
      for (const [i, q] of questions.entries()) {
        const picked = q.options[Number(keys[i])]
        if (picked) answers[q.question] = picked.label
        else if (keys[i] !== undefined) dismissed = true
      }
      const left = keys.includes(ASK_SAID) ? ASK_IN_WORDS : keys.includes(ASK_REPLIED) ? ASK_DEFERRED : null
      if (left) {
        const given = Object.entries(answers).map(([question, label]) => `- ${question} → ${label}`)
        const message = given.length ? `${left}\nAlready answered:\n${given.join("\n")}` : left
        return { behavior: "deny", message }
      }
      if (dismissed) return { behavior: "deny", message: "The user dismissed the question." }
      return { behavior: "allow", updatedInput: { ...input, answers } }
    }
    const always = o.suggestions && o.suggestions.length > 0
    const plan = typeof input.plan === "string" ? input.plan.split("\n") : null
    const key = await host.ask({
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
    return { behavior: "deny", message: key === ASK_REPLIED ? APPROVAL_DEFERRED : "The user denied this." }
  }

  const endpoint: Record<string, string> = route ? {} : botEndpointEnv()
  const customEndpoint =
    Boolean(route) ||
    Object.keys(endpoint).length > 0 ||
    Boolean(
      process.env.ANTHROPIC_BASE_URL ||
        process.env.CLAUDE_CODE_USE_BEDROCK ||
        process.env.CLAUDE_CODE_USE_VERTEX ||
        process.env.CLAUDE_CODE_USE_FOUNDRY,
    )
  const taskId = process.env.ROVE_TASK_ID
  let compactWindow = (taskId && listBots().find((bot) => bot.taskId === taskId)?.compactWindow) || null
  const options: Options = {
    cwd: host.cwd,
    pathToClaudeCodeExecutable: await findClaudeBinary(),
    includePartialMessages: true,
    systemPrompt: { type: "preset", preset: "claude_code" },
    settingSources: ["user", "project", "local"],
    canUseTool,
    ...(args.resume ? { resume: args.resume } : args.sessionId ? { sessionId: args.sessionId } : {}),
    ...(args.model ? { model: args.model } : {}),
    ...(compactWindow ? { settings: { autoCompactWindow: compactWindow } } : {}),
    ...(args.effort ? { extraArgs: { effort: args.effort } } : {}),
    ...(args.addDirs.length > 0 ? { additionalDirectories: [...args.addDirs] } : {}),
    ...(args.mode ? { permissionMode: args.mode as PermissionMode } : {}),
    ...(args.mode === "bypassPermissions" ? { allowDangerouslySkipPermissions: true } : {}),
    stderr: (data) => host.note(data.trimEnd()),
    ...(Object.keys(endpoint).length > 0 ? { env: { ...(process.env as Record<string, string>), ...endpoint } } : {}),
    ...(args.group && {
      systemPrompt: "You are one member of a group chat. Answer the conversation in plain text or Markdown.",
      settingSources: [],
      settings: { autoMemoryEnabled: false },
      title: "Group chat",
      tools: [],
      maxTurns: 1,
      persistSession: false,
    }),
    ...(args.judge && {
      systemPrompt: "Answer only with the single line of JSON the user asks for.",
      settingSources: [],
      settings: { autoMemoryEnabled: false },
      title: "Group chat",
      tools: [],
      maxTurns: 1,
      persistSession: false,
      includePartialMessages: false,
    }),
  }
  if (route) {
    options.env = magpieChildEnv(process.env, route.env)
    options.settings = { ...(options.settings as Record<string, unknown> | undefined), env: { ...route.env } }
  }
  const session = query({ prompt: prompts(), options })
  let currentModel: string | null = args.model ?? endpoint.ANTHROPIC_MODEL ?? null
  let knownModels: readonly ClaudeSupportedModel[] = []
  let unrecognizedModel: string | null = null
  if (route) host.update({ models: route.models, ...(currentModel ? { model: currentModel } : {}) })
  const syncModels = (route ? Promise.resolve([]) : session.supportedModels())
    .then(async (raw) => {
      const list = raw as readonly ClaudeSupportedModel[]
      knownModels = customEndpoint ? list : list.filter((m) => m.description !== "Custom model")
      const res = resolveClaudeModels(list, currentModel, customEndpoint)
      if (res.unrecognized) {
        const want = res.unrecognized
        let msg = `Model "${want}" is not available on Claude`
        try {
          await session.setModel("default")
          currentModel = res.fallback ?? null
          msg = `Model "${want}" is not available on Claude; using ${res.fallback ?? "default"}`
        } catch (err) {
          unrecognizedModel = want
          msg = `Model "${want}" is not available on Claude: ${err instanceof Error ? err.message : String(err)}`
        }
        host.note(msg)
        host.update({
          ...(res.models.length > 0 ? { models: res.models } : {}),
          ...(currentModel ? { model: currentModel } : {}),
          modelError: msg,
        })
        return
      }
      if (res.resolved) currentModel = res.resolved
      if (res.models.length > 0 || res.resolved)
        host.update({
          ...(res.models.length > 0 ? { models: res.models } : {}),
          ...(res.resolved ? { model: res.resolved } : {}),
        })
    })
    .catch(() => {})
  if (args.model && !customEndpoint) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      syncModels,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 5000)
      }),
    ])
    if (timer) clearTimeout(timer)
  }

  let watch: ReturnType<typeof setInterval> | null = null
  const unwatch = (): void => {
    if (watch) clearInterval(watch)
    watch = null
  }
  const watchLatestCommandOutput = (sessionId: string, taskId: string): void => {
    unwatch()
    let path: string | null = null
    watch = setInterval(() => {
      path ??= findRunningCommandOutputFile(sessionId, taskId)
      const tail = path && readFileTail(path)
      if (tail) host.output(tail)
    }, OUTPUT_POLL_MS)
  }

  const read = async (): Promise<void> => {
    for await (const message of session) {
      const m = message as SdkMessage
      if (m.type === "system") {
        if (
          m.subtype === "task_started" &&
          m.task_type === "local_bash" &&
          !m.is_backgrounded &&
          m.session_id &&
          m.task_id
        )
          watchLatestCommandOutput(m.session_id, m.task_id)
        else if (m.subtype === "task_notification") unwatch()
        const model = handleClaudeSystemMessage(m, host)
        if (model) currentModel = model
        continue
      }
      if (m.parent_tool_use_id) continue
      if (m.type === "stream_event" && m.event) {
        const e = m.event
        if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text)
          host.stream(e.delta.text)
      } else if (m.type === "assistant") {
        const msgModel = m.message?.model
        if (typeof msgModel === "string" && msgModel && !msgModel.startsWith("<") && msgModel !== currentModel) {
          currentModel = msgModel
          host.update({ model: msgModel })
        }
        if (Array.isArray(m.message?.content)) {
          for (const block of m.message.content as {
            type: string
            text?: string
            name?: string
            input?: Record<string, unknown>
          }[]) {
            if (block.type === "text" && block.text) host.settle(block.text)
            else if (block.type === "tool_use" && block.name) host.tool(toolLabel(block.name, block.input ?? {}))
          }
        }
      } else if (m.type === "user") {
        const parts: unknown = m.message?.content
        if (Array.isArray(parts) && parts.some((part) => part?.type === "tool_result")) {
          unwatch()
          host.tool(null)
        }
      } else if (m.type === "result") {
        unwatch()
        const rawErr = m.is_error ? m.errors?.join("\n") || m.result || m.subtype || "failed" : undefined
        const err =
          rawErr && unrecognizedModel && rawErr === "Prompt is too long"
            ? `Model "${unrecognizedModel}" is not available on Claude`
            : rawErr
        host.turnEnd(err)
      }
    }
  }

  return {
    mode: args.mode ?? null,
    lockedModes: claudeLockedModes(args.mode),
    model: currentModel,
    compactWindow,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done: read(),
    send: (text) => {
      waiting.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null })
      wake?.()
    },
    interrupt: () => session.interrupt(),
    setMode: (mode) => session.setPermissionMode(mode as PermissionMode),
    setModel: async (model) => {
      if (route) throw new Error("A Magpie bot changes model by restarting its session")
      if (!customEndpoint && knownModels.length > 0 && !isKnownClaudeModel(model, knownModels))
        throw new Error(`Model "${model}" is not available on Claude`)
      await session.setModel(model)
      currentModel = model
      unrecognizedModel = null
    },
    setCompactWindow: async (window) => {
      await session.applyFlagSettings({ autoCompactWindow: window })
      compactWindow = window
    },
    close: () => {
      closed = true
      unwatch()
      wake?.()
    },
  }
}
