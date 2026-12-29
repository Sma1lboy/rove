import { stripVTControlCharacters } from "node:util"
import type { CanUseTool, Options, PermissionMode, Query } from "@anthropic-ai/claude-agent-sdk"
import { logClient } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { magpieChildEnv } from "../../core/magpie-sessions.ts"
import {
  APPROVAL_DEFERRED,
  ASK_DEFERRED,
  ASK_IN_WORDS,
  ASK_REPLIED,
  ASK_SAID,
  type HeadlessHost,
  type HeadlessMode,
  askSteps,
  toolLabel,
} from "../../headless/live.ts"
import { CHAT_TOOL } from "./group-chat.ts"
import type { ClaudeHeadlessArgs, ClaudeRoute, ClaudeSupportedModel } from "./headless.ts"

interface Question {
  readonly header?: string
  readonly question: string
  readonly options: readonly { readonly label: string; readonly description?: string }[]
}

export type SdkMessage = {
  type: string
  subtype?: string
  status?: string | null
  compact_result?: string
  compact_error?: string
  parent_tool_use_id?: string | null
  permissionMode?: HeadlessMode
  model?: string
  session_id?: string
  hook_event?: string
  capabilities?: readonly string[]
  command_uuid?: string
  state?: string
  task_id?: string
  task_type?: string
  is_backgrounded?: boolean
  event?: {
    type: string
    delta?: { type: string; text?: string }
    content_block?: { type: string; name?: string; id?: string }
  }
  message?: { content?: unknown; model?: string }
  error?: string
  is_error?: boolean
  result?: string
  errors?: readonly string[]
}

type UntypedAskReason = Pick<Parameters<CanUseTool>[2], "decisionReason" | "matchedAskRule"> & {
  readonly decisionReasonType?: string
  readonly decisionReasonCode?: string
}

export function bypassVerdict(o: UntypedAskReason): "ask" | "allow" | "rewrite" {
  if (o.decisionReasonType !== "safetyCheck" || o.matchedAskRule) return "ask"
  const reason = o.decisionReason ?? ""
  if (/Dangerous rm operation on (critical path|working directory|mounted drive)/.test(reason)) return "ask"
  if (reason.includes("Dangerous rm operation on")) return "rewrite"
  return o.decisionReasonCode === "wide_removal" ? "ask" : "allow"
}

const rewriteRemoval = (reason: string): string =>
  `This did not run, and nobody was asked: ${reason}. Rewrite the command so the folder it removes is certain (a literal path, or "\${VAR:?}"), then run it again.`

export function createClaudeCanUseTool(host: HeadlessHost, mode: () => HeadlessMode | null): CanUseTool {
  return async (name, input, o) => {
    const id = o.toolUseID
    if (name === "AskUserQuestion" && Array.isArray(input.questions)) {
      const questions = input.questions as Question[]
      const answers: Record<string, string> = {}
      const keys = await askSteps(
        { ask: (card) => host.ask(card, o.signal), keep: host.keep },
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
    const why: UntypedAskReason = o
    const reason = stripVTControlCharacters(o.decisionReason ?? "")
    const verdict = mode() === "bypassPermissions" && !plan ? bypassVerdict(why) : "ask"
    const kind = [why.decisionReasonType, why.decisionReasonCode, o.matchedAskRule && "askRule"].filter(Boolean)
    logClient(
      "claude-permission",
      `${verdict} ${name} ${id} mode=${mode()} type=${kind.join("/") || "none"} reason=${JSON.stringify(reason)}`,
    )
    if (verdict === "allow") return { behavior: "allow", updatedInput: input }
    if (verdict === "rewrite") return { behavior: "deny", message: rewriteRemoval(reason) }
    const key = await host.ask(
      {
        id,
        title: o.title ?? `Allow ${o.displayName ?? name}?`,
        body: plan ?? [toolLabel(name, input), ...(o.description ? [o.description] : []), ...(reason ? [reason] : [])],
        options: [
          { key: "allow", label: "Allow" },
          ...(always ? [{ key: "always", label: "Always allow" }] : []),
          { key: "deny", label: "Deny" },
        ],
      },
      o.signal,
    )
    if (key === "allow") return { behavior: "allow", updatedInput: input }
    if (key === "always") return { behavior: "allow", updatedInput: input, updatedPermissions: o.suggestions }
    return { behavior: "deny", message: key === ASK_REPLIED ? APPROVAL_DEFERRED : "The user denied this." }
  }
}

export function buildClaudeQueryOptions(params: {
  readonly args: ClaudeHeadlessArgs
  readonly host: HeadlessHost
  readonly executable: string
  readonly canUseTool: CanUseTool
  readonly endpoint: Readonly<Record<string, string>>
  readonly compactWindow: number | null
  readonly route?: ClaudeRoute
  readonly confirmResume?: boolean
  readonly extra?: Partial<Options>
}): Options {
  const { args, host, executable, canUseTool, endpoint, compactWindow, route } = params
  const settings = {
    ...(compactWindow ? { autoCompactWindow: compactWindow } : {}),
    ...(params.confirmResume
      ? { hooks: { SessionStart: [{ hooks: [{ type: "command" as const, command: "exit 0" }] }] } }
      : {}),
  }
  const options: Options = {
    cwd: host.cwd,
    pathToClaudeCodeExecutable: executable,
    includePartialMessages: true,
    systemPrompt: { type: "preset", preset: "claude_code" },
    settingSources: ["user", "project", "local"],
    canUseTool,
    ...(args.resume ? { resume: args.resume } : args.sessionId ? { sessionId: args.sessionId } : {}),
    ...(args.model ? { model: args.model } : {}),
    ...(Object.keys(settings).length > 0 ? { settings } : {}),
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
  Object.assign(options, params.extra)
  if (route) {
    options.env = magpieChildEnv(process.env, route.env)
    options.settings = { ...(options.settings as Record<string, unknown> | undefined), env: { ...route.env } }
  }
  return options
}

export interface ClaudeModelState {
  currentModel: string | null
  knownModels: readonly ClaudeSupportedModel[]
  unrecognizedModel: string | null
}

export async function readClaudeStream(params: {
  readonly session: Query
  readonly host: HeadlessHost
  readonly modelState: ClaudeModelState
  readonly handleSystem: (m: SdkMessage) => string | undefined
  readonly watchLatestCommandOutput: (sessionId: string, taskId: string) => void
  readonly unwatch: () => void
  readonly onChat?: (toolUseId: string | undefined) => void
  readonly onRead?: (uuid: string) => void
}): Promise<void> {
  const { session, host, modelState, handleSystem, watchLatestCommandOutput, unwatch } = params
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
      const model = handleSystem(m)
      if (model) modelState.currentModel = model
      continue
    }
    if (m.type === "command_lifecycle") {
      if (m.command_uuid && (m.state === "started" || m.state === "completed")) params.onRead?.(m.command_uuid)
      continue
    }
    if (m.parent_tool_use_id) {
      host.moved()
      continue
    }
    if (m.type === "stream_event" && m.event) {
      const e = m.event
      const block = e.type === "content_block_start" ? e.content_block?.type : undefined
      if (block === "thinking" || block === "redacted_thinking") host.moved("thinking")
      else if (block === "tool_use") host.moved("preparing")
      else if (e.type === "content_block_delta") host.moved()
      if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) host.stream(e.delta.text)
      else if (e.type === "content_block_start" && e.content_block?.name === CHAT_TOOL)
        params.onChat?.(e.content_block.id)
    } else if (m.type === "assistant") {
      const msgModel = m.message?.model
      if (
        typeof msgModel === "string" &&
        msgModel &&
        !msgModel.startsWith("<") &&
        msgModel !== modelState.currentModel
      ) {
        modelState.currentModel = msgModel
        host.update({ model: msgModel })
      }
      if (Array.isArray(m.message?.content)) {
        for (const block of m.message.content as {
          type: string
          text?: string
          name?: string
          input?: Record<string, unknown>
        }[]) {
          if (block.type === "text" && block.text) {
            if (!m.error) host.settle(block.text)
          } else if (block.type === "tool_use" && block.name) host.tool(toolLabel(block.name, block.input ?? {}))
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
        rawErr && modelState.unrecognizedModel && rawErr === "Prompt is too long"
          ? `Model "${modelState.unrecognizedModel}" is not available on Claude`
          : rawErr
      host.turnEnd(err)
    }
  }
}
