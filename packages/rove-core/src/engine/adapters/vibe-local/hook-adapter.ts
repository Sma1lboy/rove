import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { roveHookInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { claudeStyleConfigDir } from "../../hooks/claude-style-hook-adapter.ts"
import {
  type EngineHookAdapter,
  type EngineSessionRef,
  sessionIdRefFromPayload,
} from "../../hooks/hook-adapter-base.ts"
import {
  GATED_TOOL_VERBS,
  type HookEditOutcome,
  type HookEventSpec,
  hookCommandQuoting,
  roveHookArgs,
} from "../../hooks/json-hooks.ts"
import {
  appendTomlHookBlock,
  editTomlConfig,
  isRoveTomlHookTable,
  removeTomlHookBlock,
  tomlRefusal,
  wrapTomlHookBlock,
} from "../../hooks/toml-hook-block.ts"

export const VIBE_HOOK_EVENT_MAP: readonly HookEventSpec[] = [
  { event: "pre_agent", matcher: "main", verb: "turn-start" },
  { event: "post_agent", matcher: "main", verb: "turn-complete" },
  { event: "pre_tool", verb: "tool-pre" },
  { event: "post_tool", verb: "tool-post" },
]

const HOOK_TIMEOUT_SECONDS = 10
const VIBE_HOOK_VERBS: readonly string[] = VIBE_HOOK_EVENT_MAP.map((spec) => spec.verb)

function removeVibeHookBlock(content: string): string {
  return removeTomlHookBlock(content, (body) => isRoveTomlHookTable(body, VIBE_HOOK_VERBS))
}

export function vibeHome(): string {
  return claudeStyleConfigDir("VIBE_HOME", ".vibe")
}

export function renderVibeHookBlock(
  inv: readonly string[] = roveHookInvocation(),
  opts: { toolEvents?: boolean } = {},
): string {
  const lines: string[] = []
  for (const spec of VIBE_HOOK_EVENT_MAP) {
    if (!opts.toolEvents && GATED_TOOL_VERBS.has(spec.verb)) continue
    const command = quoteShellArgv([...inv, "hook", spec.verb, ...roveHookArgs("vibe")], hookCommandQuoting())
    lines.push("[[hooks]]")
    lines.push(`name = ${JSON.stringify(`rove-${spec.verb}`)}`)
    lines.push(`type = ${JSON.stringify(spec.event)}`)
    if (spec.matcher) lines.push(`match = ${JSON.stringify(spec.matcher)}`)
    lines.push(`command = ${JSON.stringify(command)}`)
    lines.push(`timeout = ${HOOK_TIMEOUT_SECONDS}`)
    lines.push("")
  }
  return wrapTomlHookBlock(lines)
}

export class VibeHookAdapter implements EngineHookAdapter {
  readonly vendor = "vibe" as const

  supportsHooks(): boolean {
    return true
  }

  globalSettingsPath(): string {
    return join(vibeHome(), "hooks.toml")
  }

  activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    if ((kind === "tool-pre" || kind === "tool-post") && typeof payload.tool_name === "string") {
      return { tool: { name: payload.tool_name } }
    }
    return undefined
  }

  sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionIdRefFromPayload(payload)
  }

  async installActivityHooks(settingsFilePath: string, opts: { toolEvents?: boolean } = {}): Promise<HookEditOutcome> {
    if (!existsSync(dirname(settingsFilePath))) return { ok: true }
    return editTomlConfig(settingsFilePath, (cur) =>
      appendTomlHookBlock(removeVibeHookBlock(cur), renderVibeHookBlock(undefined, opts)),
    )
  }

  async removeActivityHooks(settingsFilePath: string): Promise<void> {
    if (existsSync(settingsFilePath)) await editTomlConfig(settingsFilePath, removeVibeHookBlock)
  }

  hookConfigRefusal(raw: string): string | undefined {
    return tomlRefusal(raw)
  }

  supportsWorktreeSync(): boolean {
    return false
  }

  async removeWorktreeSyncHook(): Promise<void> {}

  async removeWorktreeWatchHook(): Promise<void> {}
}
