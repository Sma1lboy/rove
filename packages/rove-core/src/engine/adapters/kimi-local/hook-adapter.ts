import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { quoteShellArgv } from "@sma1lboy/rove-core/lib/shell-command.ts"
import { parse as parseToml } from "smol-toml"
import { userHome, vendorConfigHome } from "../../core/vendor-home.ts"
import type { EngineHookAdapter, EngineSessionRef } from "../../hooks/hook-adapter.ts"
import {
  GATED_TOOL_VERBS,
  type HookEditOutcome,
  type HookEventSpec,
  hookCommandQuoting,
  isRoveHook,
  roveHookArgs,
} from "../../hooks/json-hooks.ts"

export const KIMI_HOOK_EVENT_MAP: readonly HookEventSpec[] = [
  { event: "SessionStart", verb: "session-start" },
  { event: "UserPromptSubmit", verb: "turn-start" },
  { event: "Stop", verb: "turn-complete" },
  { event: "StopFailure", verb: "turn-failed" },
  { event: "Interrupt", verb: "turn-interrupted" },
  { event: "PermissionRequest", verb: "awaiting-input" },
  { event: "SessionEnd", verb: "session-end" },
  { event: "PreCompact", verb: "pre-compact" },
  { event: "PostCompact", verb: "post-compact" },
  { event: "SubagentStart", verb: "subagent-start" },
  { event: "SubagentStop", verb: "subagent-stop" },
  { event: "PreToolUse", verb: "tool-pre" },
  { event: "PostToolUse", verb: "tool-post" },
  { event: "PostToolUseFailure", verb: "tool-failed" },
]

export const ROVE_KIMI_HOOK_EVENTS: readonly string[] = [...new Set(KIMI_HOOK_EVENT_MAP.map((e) => e.event))]

const BLOCK_BEGIN = "# >>> rove hooks"
const BLOCK_END = "# <<< rove hooks"
const HOOK_TIMEOUT_SECONDS = 10

export function kimiConfigPath(home: string = userHome()): string {
  return join(vendorConfigHome("kimi", { env: (k) => process.env[k], home: () => home }), "config.toml")
}

export function renderKimiHookBlock(
  inv: readonly string[] = roveHookInvocation(),
  opts: { toolEvents?: boolean } = {},
): string {
  const lines: string[] = [BLOCK_BEGIN]
  for (const spec of KIMI_HOOK_EVENT_MAP) {
    if (!opts.toolEvents && GATED_TOOL_VERBS.has(spec.verb)) continue
    const command = quoteShellArgv([...inv, "hook", spec.verb, ...roveHookArgs("kimi")], hookCommandQuoting())
    lines.push("[[hooks]]")
    lines.push(`event = ${JSON.stringify(spec.event)}`)
    if (spec.matcher) lines.push(`matcher = ${JSON.stringify(spec.matcher)}`)
    lines.push(`command = ${JSON.stringify(command)}`)
    lines.push(`timeout = ${HOOK_TIMEOUT_SECONDS}`)
    lines.push("")
  }
  lines.push(BLOCK_END)
  return lines.join("\n")
}

const KIMI_HOOK_VERBS: readonly string[] = KIMI_HOOK_EVENT_MAP.map((spec) => spec.verb)

function isRoveHookTable(body: readonly string[]): boolean {
  try {
    const doc = parseToml(["[[hooks]]", ...body].join("\n"))
    return Array.isArray(doc.hooks) && isRoveHook(doc.hooks[0], KIMI_HOOK_VERBS)
  } catch {
    return false
  }
}

export function removeKimiHookBlock(content: string): string {
  const lines = content.split("\n")
  const out: string[] = []
  let removed = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const trimmed = line.trim()
    if (trimmed === BLOCK_BEGIN || trimmed === BLOCK_END) {
      removed = true
      continue
    }
    if (trimmed === "[[hooks]]") {
      let end = i + 1
      while (end < lines.length && !/^\s*(\[|#|$)/.test(lines[end] ?? "")) end++
      if (isRoveHookTable(lines.slice(i + 1, end))) {
        removed = true
        i = end - 1
        continue
      }
    }
    if (removed && trimmed === "" && (out.length === 0 || out[out.length - 1] === "")) continue
    removed = false
    out.push(line)
  }
  return out.join("\n")
}

export function mergeKimiHooks(
  content: string,
  install: boolean,
  inv: readonly string[] = roveHookInvocation(),
  opts: { toolEvents?: boolean } = {},
): string {
  const base = removeKimiHookBlock(content)
  if (!install) return base
  const trimmed = base.replace(/\n+$/, "")
  const lead = trimmed.length > 0 ? `${trimmed}\n\n` : ""
  return `${lead}${renderKimiHookBlock(inv, opts)}\n`
}

function kimiFailureDetail(payload: Record<string, unknown>): EngineActivityDetail {
  const type = typeof payload.error_type === "string" ? payload.error_type : ""
  const message = typeof payload.error_message === "string" ? payload.error_message : ""
  const note = type || undefined
  const failure = ((): EngineActivityDetail["failure"] => {
    if (type === "APIProviderRateLimitError" || message.includes("provider.rate_limit")) return "rate_limit"
    if (type === "APIProviderQuotaExhaustedError") return "rate_limit"
    if (message.includes("provider.auth_error")) return "billing"
    return "other"
  })()
  return { failure, ...(note ? { note } : {}) }
}

export class KimiHookAdapter implements EngineHookAdapter {
  readonly vendor = "kimi" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return kimiConfigPath()
  }

  activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    if (kind === "turn-failed") return kimiFailureDetail(payload)
    if (kind === "awaiting-input") return { waiting: "permission" }
    if (kind === "tool-pre" || kind === "tool-post" || kind === "tool-failed") {
      return { tool: { ...(typeof payload.tool_name === "string" ? { name: payload.tool_name } : {}) } }
    }
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    if (typeof payload.session_id !== "string" || !payload.session_id) return undefined
    return { sessionId: payload.session_id }
  }

  async installActivityHooks(settingsFilePath: string, opts: { toolEvents?: boolean } = {}): Promise<HookEditOutcome> {
    if (!existsSync(dirname(settingsFilePath))) return { ok: true }
    await editTomlConfig(settingsFilePath, (cur) => mergeKimiHooks(cur, true, undefined, opts))
    return { ok: true }
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (!existsSync(settingsFilePath)) return
    await editTomlConfig(settingsFilePath, (cur) => mergeKimiHooks(cur, false))
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}

async function editTomlConfig(path: string, transform: (current: string) => string): Promise<void> {
  try {
    let current = ""
    try {
      current = await readFile(path, "utf8")
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) return
    }
    const next = transform(current)
    if (next === current) return
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, next)
  } catch {}
}
