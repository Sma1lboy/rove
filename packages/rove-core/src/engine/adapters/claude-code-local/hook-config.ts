import { join } from "node:path"
import type { EngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { vendorConfigHome } from "../../core/vendor-home.ts"
import type { HookEventSpec } from "../../hooks/json-hooks.ts"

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

export function claudeSettingsPath(): string {
  return join(vendorConfigHome("claude"), "settings.json")
}
