import { join } from "node:path"
import type { EngineActivityDetail, EngineActivityKind } from "@sma1lboy/rove-core/engine/hook-events.ts"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import type { EngineSessionRef } from "../hook-adapter.ts"
import { JsonHookAdapter, editJsonSettings } from "../json-hook-adapter.ts"
import {
  type HookEventSpec,
  buildActivityHooks,
  mergeActivityHooks as mergeActivityHooksCore,
  removeRoveHooks,
  removeWorktreeWatchHook,
} from "../json-hooks.ts"
import { vendorConfigHome } from "../vendor-home.ts"

export { removeWorktreeWatchHook }

export const CLAUDE_HOOK_EVENT_MAP: readonly HookEventSpec[] = [
  { event: "SessionStart", verb: "session-start" },
  { event: "UserPromptSubmit", verb: "turn-start" },
  { event: "Stop", verb: "turn-complete" },
  { event: "StopFailure", verb: "turn-failed" },
  { event: "Notification", matcher: "permission_prompt", verb: "awaiting-input" },
  { event: "Notification", matcher: "elicitation_dialog", verb: "awaiting-input" },
  { event: "SessionEnd", verb: "session-end" },
  { event: "PreCompact", verb: "pre-compact" },
  { event: "PostCompact", verb: "post-compact" },
  { event: "SubagentStart", verb: "subagent-start" },
  { event: "SubagentStop", verb: "subagent-stop" },
  { event: "PreToolUse", verb: "tool-pre" },
  { event: "PostToolUse", verb: "tool-post" },
  { event: "PostToolUseFailure", verb: "tool-failed" },
]

export function claudeVerbForHookEvent(event: string): EngineActivityKind | undefined {
  return CLAUDE_HOOK_EVENT_MAP.find((e) => e.event === event)?.verb
}

function failureFromErrorType(errorType: unknown): EngineActivityDetail["failure"] {
  if (typeof errorType !== "string") return "other"
  if (errorType === "rate_limit") return "rate_limit"
  if (errorType === "overloaded") return "transient"
  if (errorType === "billing_error") return "billing"
  if (errorType === "server_error") return "transient"
  return "other"
}

export function claudeSettingsPath(): string {
  return join(vendorConfigHome("claude"), "settings.json")
}

const WORKTREE_SYNC_VERB = "worktree-created"

export function buildClaudeHooks(inv?: readonly string[]): Record<string, unknown> {
  return inv ? buildActivityHooks(CLAUDE_HOOK_EVENT_MAP, inv) : buildActivityHooks(CLAUDE_HOOK_EVENT_MAP)
}

export function mergeActivityHooks(
  current: Record<string, unknown>,
  install: boolean,
  inv?: readonly string[],
): Record<string, unknown> {
  return inv
    ? mergeActivityHooksCore(current, install, CLAUDE_HOOK_EVENT_MAP, inv)
    : mergeActivityHooksCore(current, install, CLAUDE_HOOK_EVENT_MAP)
}

export function mergeWorktreeSyncHook(
  current: Record<string, unknown>,
  command: string | null,
): Record<string, unknown> {
  const { hooks: rawHooks, ...restSettings } = current
  const { WorktreeCreate, ...otherHooks } = isObject(rawHooks) ? rawHooks : {}
  const prior = Array.isArray(WorktreeCreate) ? WorktreeCreate : []
  const kept = removeRoveHooks(prior, [WORKTREE_SYNC_VERB])
  if (command !== null) kept.push({ hooks: [{ type: "command", command }] })
  const nextHooks: Record<string, unknown> = { ...otherHooks }
  if (kept.length > 0) nextHooks.WorktreeCreate = kept
  return Object.keys(nextHooks).length > 0 ? { ...restSettings, hooks: nextHooks } : { ...restSettings }
}

export class ClaudeHookAdapter extends JsonHookAdapter {
  readonly vendor = "claude" as const
  protected readonly eventMap = CLAUDE_HOOK_EVENT_MAP

  globalSettingsPath(): string {
    return claudeSettingsPath()
  }

  override activityDetailFromPayload(
    kind: EngineActivityKind,
    payload: Record<string, unknown>,
  ): EngineActivityDetail | undefined {
    if (kind === "turn-failed") {
      const note = payload.error_details ?? payload.error_message ?? payload.last_assistant_message
      return {
        failure: failureFromErrorType(payload.error ?? payload.error_type),
        ...(typeof note === "string" ? { note: note.slice(0, 500) } : {}),
      }
    }
    if (kind === "awaiting-input") {
      return { waiting: payload.notification_type === "elicitation_dialog" ? "input" : "permission" }
    }
    if (kind === "tool-pre" || kind === "tool-post" || kind === "tool-failed") {
      return {
        tool: {
          ...(typeof payload.tool_name === "string" ? { name: payload.tool_name } : {}),
          ...(typeof payload.tool_use_id === "string" ? { id: payload.tool_use_id } : {}),
        },
      }
    }
    if (kind === "pre-compact" || kind === "post-compact") {
      return { compact: { trigger: payload.trigger === "manual" ? "manual" : "auto" } }
    }
    if (kind === "subagent-start" || kind === "subagent-stop") {
      return {
        subagent: {
          ...(typeof payload.agent_type === "string" ? { type: payload.agent_type } : {}),
          ...(typeof payload.agent_id === "string" ? { id: payload.agent_id } : {}),
        },
      }
    }
    return undefined
  }

  override sessionFromPayload(payload: Record<string, unknown>): EngineSessionRef | undefined {
    if (typeof payload.session_id !== "string" || !payload.session_id) return undefined
    return {
      sessionId: payload.session_id,
      ...(typeof payload.transcript_path === "string" && payload.transcript_path
        ? { transcriptPath: payload.transcript_path }
        : {}),
    }
  }

  isUnattendedSession(env: NodeJS.ProcessEnv): boolean {
    return env.CLAUDE_CODE_SESSION_ATTENDED === "0"
  }

  async externallyManagedHooks(): Promise<{ readonly notice?: string } | undefined> {
    const { isRovePluginEnabled, detectLegacyInstalls, migrationHint } = await import("./plugin-migration.ts")
    if (!isRovePluginEnabled()) return undefined
    const notice = migrationHint(detectLegacyInstalls(), ROVE_PRODUCT_NAME)
    return notice ? { notice } : {}
  }

  override supportsWorktreeSync(): boolean {
    return true
  }

  override async removeWorktreeSyncHook(settingsFilePath: string): Promise<void> {
    await editJsonSettings(settingsFilePath, (cur) => mergeWorktreeSyncHook(cur, null))
  }
}
