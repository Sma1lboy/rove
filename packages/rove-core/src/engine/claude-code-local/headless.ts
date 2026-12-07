import { type CanUseTool, type Options, type PermissionMode, query } from "@anthropic-ai/claude-agent-sdk"
import { botEndpointEnv } from "../../bots/endpoint.ts"
import { HEADLESS_MODES, type HeadlessMode, type HeadlessRunner, toolLabel } from "../headless/live.ts"
import { findClaudeBinary } from "./binary.ts"

export interface ClaudeHeadlessArgs {
  readonly resume?: string
  readonly sessionId?: string
  readonly model?: string
  readonly effort?: string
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
const isMode = (value: string | undefined): value is HeadlessMode => HEADLESS_MODES.includes(value as HeadlessMode)

export function parseClaudeHeadlessArgs(argv: readonly string[]): ClaudeHeadlessArgs {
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

interface Question {
  readonly question: string
  readonly options: readonly { readonly label: string; readonly description?: string }[]
}

type SdkMessage = {
  type: string
  subtype?: string
  parent_tool_use_id?: string | null
  permissionMode?: HeadlessMode
  model?: string
  session_id?: string
  event?: { type: string; delta?: { type: string; text?: string } }
  message?: { content?: unknown }
  is_error?: boolean
  result?: string
  errors?: readonly string[]
}

interface SupportedModel {
  readonly value: string
  readonly resolvedModel?: string
  readonly displayName?: string
  readonly overflow?: boolean
}

export const runClaudeHeadless: HeadlessRunner = async (argv, host) => {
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
      const answers: Record<string, string> = {}
      for (const [i, q] of (input.questions as Question[]).entries()) {
        const key = await host.ask({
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
    return { behavior: "deny", message: "The user denied this." }
  }

  const endpoint = botEndpointEnv()
  const options: Options = {
    cwd: host.cwd,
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
    stderr: (data) => host.note(data.trimEnd()),
    ...(Object.keys(endpoint).length > 0 ? { env: { ...(process.env as Record<string, string>), ...endpoint } } : {}),
  }
  const session = query({ prompt: prompts(), options })
  let currentModel: string | null = args.model ?? endpoint.ANTHROPIC_MODEL ?? null
  void session
    .supportedModels()
    .then((raw) => {
      const list = raw as readonly SupportedModel[]
      const models = list
        .filter((m) => m.value !== "default" && !m.overflow)
        .map((m) => {
          const id = m.resolvedModel || m.value
          return { id, ...(m.displayName ? { label: m.displayName } : {}) }
        })
      const matched = currentModel ? list.find((m) => m.value === currentModel)?.resolvedModel : undefined
      const fallback = !currentModel ? list.find((m) => m.value === "default")?.resolvedModel : undefined
      const resolved = matched ?? fallback
      if (resolved) currentModel = resolved
      if (models.length > 0 || resolved)
        host.update({ ...(models.length > 0 ? { models } : {}), ...(resolved ? { model: resolved } : {}) })
    })
    .catch(() => {})

  const read = async (): Promise<void> => {
    for await (const message of session) {
      const m = message as SdkMessage
      if (m.type === "system") {
        if (m.subtype === "init" && m.session_id) host.session(m.session_id)
        if (m.subtype === "init" && typeof m.model === "string" && m.model) {
          currentModel = m.model
          host.update({ model: m.model })
        }
        if ((m.subtype === "init" || m.subtype === "status") && isMode(m.permissionMode))
          host.update({ mode: m.permissionMode })
        continue
      }
      if (m.parent_tool_use_id) continue
      if (m.type === "stream_event" && m.event) {
        const e = m.event
        if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text)
          host.stream(e.delta.text)
      } else if (m.type === "assistant" && Array.isArray(m.message?.content)) {
        for (const block of m.message.content as {
          type: string
          text?: string
          name?: string
          input?: Record<string, unknown>
        }[]) {
          if (block.type === "text" && block.text) host.settle(block.text)
          else if (block.type === "tool_use" && block.name) host.tool(toolLabel(block.name, block.input ?? {}))
        }
      } else if (m.type === "user") {
        const parts: unknown = m.message?.content
        if (Array.isArray(parts) && parts.some((part) => part?.type === "tool_result")) host.tool(null)
      } else if (m.type === "result")
        host.turnEnd(m.is_error ? m.errors?.join("\n") || m.result || m.subtype || "failed" : undefined)
    }
  }

  return {
    mode: args.mode ?? null,
    model: currentModel,
    ...(args.prompt ? { prompt: args.prompt } : {}),
    done: read(),
    send: (text) => {
      waiting.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null })
      wake?.()
    },
    interrupt: () => session.interrupt(),
    setMode: (mode) => session.setPermissionMode(mode as PermissionMode),
    setModel: async (model) => {
      await session.setModel(model)
      currentModel = model
    },
    close: () => {
      closed = true
      wake?.()
    },
  }
}
