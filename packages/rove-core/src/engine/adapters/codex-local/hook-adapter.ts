import { join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { vendorConfigHome } from "../../core/vendor-home.ts"
import { type EngineSessionRef, promptContext, sessionRefFromPayload } from "../../hooks/hook-adapter-base.ts"
import { JsonHookAdapter } from "../../hooks/json-hook-adapter.ts"
import { type HookEventSpec, hasRoveActivityHooks, staysQuiet } from "../../hooks/json-hooks.ts"

const EVENT_MAP: readonly HookEventSpec[] = [
  { event: "SessionStart", verb: "session-start" },
  { event: "UserPromptSubmit", verb: "turn-start" },
  { event: "Stop", verb: "turn-complete" },
  { event: "SessionEnd", verb: "session-end" },
  { event: "PreCompact", verb: "pre-compact" },
  { event: "PostCompact", verb: "post-compact" },
  { event: "SubagentStart", verb: "subagent-start" },
  { event: "SubagentStop", verb: "subagent-stop" },
  { event: "PreToolUse", verb: "tool-pre" },
  { event: "PostToolUse", verb: "tool-post" },
]

export const ROVE_CODEX_HOOK_EVENTS: readonly string[] = EVENT_MAP.map((e) => e.event)

export function codexHooksPath(): string {
  return join(vendorConfigHome("codex"), "hooks.json")
}

const isOwnUpkeep = (payload?: Record<string, unknown>): boolean =>
  payload?.transcript_path === null && payload.cwd === join(vendorConfigHome("codex"), "memories")

export class CodexHookAdapter extends JsonHookAdapter {
  readonly vendor = "codex" as const
  readonly setupCommand = "/hooks"
  protected readonly eventMap = EVENT_MAP
  readonly turnContext = promptContext

  globalSettingsPath(): string {
    return codexHooksPath()
  }

  protected override keepsLines(current: Record<string, unknown>): boolean {
    return hasRoveActivityHooks(current, EVENT_MAP) && !hasRoveActivityHooks(current, EVENT_MAP, staysQuiet)
  }

  isUnattendedSession(env: NodeJS.ProcessEnv, payload?: Record<string, unknown>): boolean {
    return Boolean(env.CODEX_THREAD_ID) || env.CLAUDECODE === "1" || isOwnUpkeep(payload)
  }

  override activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    if (kind === "tool-pre" || kind === "tool-post") {
      return { tool: { ...(typeof payload.tool_name === "string" ? { name: payload.tool_name } : {}) } }
    }
    if (kind === "pre-compact" || kind === "post-compact") {
      return { compact: { trigger: payload.trigger === "manual" ? "manual" : "auto" } }
    }
    return undefined
  }

  override sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    return sessionRefFromPayload(payload)
  }
}
