import { randomUUID } from "node:crypto"
import { type PermissionMode, type Query, query } from "@anthropic-ai/claude-agent-sdk"
import { botEndpointEnv } from "../../../bots/endpoint.ts"
import { botOfTask } from "../../../bots/home/chats.ts"
import { claudeArgvForBot, taskBot } from "../../core/magpie-sessions.ts"
import {
  HEADLESS_MODES,
  type HeadlessHost,
  type HeadlessMode,
  type HeadlessModel,
  type HeadlessRunner,
  type HeadlessSession,
} from "../../headless/live.ts"
import { findClaudeBinary } from "./binary.ts"
import { groupSessionHooks } from "./group-chat.ts"
import {
  type ClaudeModelState,
  type SdkMessage,
  buildClaudeQueryOptions,
  createClaudeCanUseTool,
  readClaudeStream,
} from "./headless-runtime.ts"
import { readSessionModel } from "./history.ts"
import { findRunningCommandOutputFile, readFileTail } from "./task-output.ts"

export interface ClaudeHeadlessArgs {
  readonly resume?: string
  readonly sessionId?: string
  readonly model?: string
  readonly effort?: string
  readonly judge?: boolean
  readonly group?: boolean
  readonly groupSession?: string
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
  "--group-session",
])
const OUTPUT_POLL_MS = 1000
const REPORTS_READ = "msg_lifecycle_v1"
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
    ...(values.get("--group-session") ? { groupSession: values.get("--group-session") } : {}),
    ...(mode ? { mode } : {}),
    addDirs,
    ...(words.length > 0 ? { prompt: words.join(" ") } : {}),
  }
}

export function handleClaudeSystemMessage(
  m: Pick<
    SdkMessage,
    "subtype" | "status" | "compact_result" | "compact_error" | "permissionMode" | "model" | "session_id" | "hook_event"
  >,
  host: Pick<HeadlessHost, "session" | "update" | "compacting" | "compacted" | "note">,
): string | undefined {
  let model: string | undefined
  if ((m.subtype === "init" || (m.subtype === "hook_started" && m.hook_event === "SessionStart")) && m.session_id)
    host.session(m.session_id)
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
  noDefault = false,
): ClaudeModelsResolution {
  const known = customEndpoint ? list : list.filter((m) => m.description !== "Custom model")
  const models = known
    .filter((m) => m.value !== "default" && !m.overflow)
    .map((m) => {
      const id = m.resolvedModel || m.value
      return { id, ...(m.displayName ? { label: m.displayName } : {}) }
    })
  const defaultModel = known.find((m) => m.value === "default")?.resolvedModel
  if (!currentModel) return { models, ...(defaultModel && !noDefault ? { resolved: defaultModel } : {}) }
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

async function syncClaudeModels(
  session: Query,
  host: HeadlessHost,
  modelState: ClaudeModelState,
  customEndpoint: boolean,
  route: ClaudeRoute | undefined,
  waitForCheck: boolean,
  noDefault = false,
): Promise<void> {
  if (route)
    host.update({ models: route.models, ...(modelState.currentModel ? { model: modelState.currentModel } : {}) })
  const syncModels = (route ? Promise.resolve([]) : session.supportedModels())
    .then(async (raw) => {
      const list = raw as readonly ClaudeSupportedModel[]
      modelState.knownModels = customEndpoint ? list : list.filter((m) => m.description !== "Custom model")
      const res = resolveClaudeModels(list, modelState.currentModel, customEndpoint, noDefault)
      if (res.unrecognized) {
        const want = res.unrecognized
        let msg = `Model "${want}" is not available on Claude`
        try {
          await session.setModel("default")
          modelState.currentModel = res.fallback ?? null
          msg = `Model "${want}" is not available on Claude; using ${res.fallback ?? "default"}`
        } catch (err) {
          modelState.unrecognizedModel = want
          msg = `Model "${want}" is not available on Claude: ${err instanceof Error ? err.message : String(err)}`
        }
        host.note(msg)
        host.update({
          ...(res.models.length > 0 ? { models: res.models } : {}),
          ...(modelState.currentModel ? { model: modelState.currentModel } : {}),
          modelError: msg,
        })
        return
      }
      if (res.resolved) modelState.currentModel = res.resolved
      if (res.models.length > 0 || res.resolved)
        host.update({
          ...(res.models.length > 0 ? { models: res.models } : {}),
          ...(res.resolved ? { model: res.resolved } : {}),
        })
    })
    .catch(() => {})
  if (waitForCheck) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      syncModels,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 5000)
      }),
    ])
    if (timer) clearTimeout(timer)
  }
}

function createCommandOutputWatcher(host: HeadlessHost): {
  watch(sessionId: string, taskId: string): void
  unwatch(): void
} {
  let timer: ReturnType<typeof setInterval> | null = null
  const unwatch = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }
  const watch = (sessionId: string, taskId: string): void => {
    unwatch()
    let path: string | null = null
    timer = setInterval(() => {
      path ??= findRunningCommandOutputFile(sessionId, taskId)
      const tail = path && readFileTail(path)
      if (tail) host.output(tail)
    }, OUTPUT_POLL_MS)
  }
  return { watch, unwatch }
}

export async function runClaudeWith(
  given: readonly string[],
  outer: HeadlessHost,
  route?: ClaudeRoute,
): Promise<HeadlessSession> {
  const argv = route ? given : claudeArgvForBot(given)
  const args = parseClaudeHeadlessArgs(argv)
  let interrupted = false
  let seen = ""
  const group = args.groupSession ? groupSessionHooks(args.groupSession, outer) : null
  const host: HeadlessHost = group
    ? {
        ...outer,
        session: (id) => {
          seen = id
          outer.session(id)
        },
        turnEnd: (error) => {
          outer.turnEnd(error)
          group.turnEnd(error, seen, interrupted)
          interrupted = false
        },
      }
    : outer
  const confirmResume = Boolean(args.resume && (route || taskBot()))
  const pinned = confirmResume ? args.sessionId : (args.resume ?? args.sessionId)
  if (pinned) host.session(pinned)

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
  let compactWindow = botOfTask(process.env.ROVE_TASK_ID)?.compactWindow ?? null
  let mode = args.mode ?? null
  const options = buildClaudeQueryOptions({
    args,
    host,
    executable: await findClaudeBinary(),
    canUseTool: createClaudeCanUseTool(host, () => mode),
    endpoint,
    compactWindow,
    route,
    confirmResume,
    ...(group && { extra: group.options }),
  })
  const session = query({ prompt: prompts(), options })
  const modelState: ClaudeModelState = {
    currentModel: args.model ?? endpoint.ANTHROPIC_MODEL ?? null,
    knownModels: [],
    unrecognizedModel: null,
  }
  const fromHistory = Boolean(confirmResume && args.resume && !route && !args.model)
  if (fromHistory)
    void readSessionModel(args.resume as string, host.cwd)
      .then((model) => {
        if (model && !modelState.currentModel) host.update({ model })
      })
      .catch(() => {})
  await syncClaudeModels(
    session,
    host,
    modelState,
    customEndpoint,
    route,
    Boolean(args.model && !customEndpoint),
    fromHistory,
  )

  const setMode = async (next: HeadlessMode): Promise<void> => {
    await session.setPermissionMode(next as PermissionMode)
    mode = next
  }
  const send = (text: string, extra = {}) => {
    group?.turnStart()
    waiting.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, ...extra })
    wake?.()
  }
  const reportsRead = Promise.withResolvers<boolean>()
  const unread = new Map<string, string>()
  const withdraw = async (uuid: string): Promise<boolean> => {
    const { cancelAsyncMessage } = session as Query & { cancelAsyncMessage?: (uuid: string) => Promise<boolean> }
    const gone = (await cancelAsyncMessage?.call(session, uuid).catch(() => false)) === true
    if (gone) unread.delete(uuid)
    return gone
  }
  let unwatch = () => {}
  const watcher = createCommandOutputWatcher(host)
  const done = readClaudeStream({
    session,
    host,
    modelState,
    handleSystem: (m) => {
      if (isMode(m.permissionMode)) mode = m.permissionMode
      if (m.subtype === "init") reportsRead.resolve(m.capabilities?.includes(REPORTS_READ) === true)
      return handleClaudeSystemMessage(m, host)
    },
    watchLatestCommandOutput: watcher.watch,
    unwatch: watcher.unwatch,
    onRead: (uuid) => {
      const id = unread.get(uuid)
      if (id !== undefined && unread.delete(uuid)) host.read(id)
    },
    ...(group && { onChat: group.chatStarted }),
  })

  return {
    mode: args.mode ?? null,
    lockedModes: claudeLockedModes(args.mode),
    model: modelState.currentModel,
    compactWindow,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done,
    send: (text) => send(text),
    steer: async (text, id) => {
      if (!(await reportsRead.promise)) return false
      const uuid = randomUUID()
      unread.set(uuid, id)
      send(text, { uuid, priority: "next" })
      return true
    },
    unsteer: async (id) => {
      const uuid = [...unread].find(([, one]) => one === id)?.[0]
      return uuid !== undefined && (await withdraw(uuid))
    },
    ready: () => {
      if (group)
        unwatch = group.ready({
          send,
          setMode,
          started: args.mode ?? null,
        })
    },
    interrupt: () => {
      interrupted = true
      return session.interrupt()
    },
    setMode,
    setModel: async (model) => {
      if (route) throw new Error("A Magpie bot changes model by restarting its session")
      if (!customEndpoint && modelState.knownModels.length > 0 && !isKnownClaudeModel(model, modelState.knownModels))
        throw new Error(`Model "${model}" is not available on Claude`)
      await session.setModel(model)
      modelState.currentModel = model
      modelState.unrecognizedModel = null
    },
    setCompactWindow: async (window) => {
      await session.applyFlagSettings({ autoCompactWindow: window })
      compactWindow = window
    },
    close: () => {
      unwatch()
      for (const uuid of unread.keys()) void withdraw(uuid)
      closed = true
      watcher.unwatch()
      wake?.()
    },
  }
}
